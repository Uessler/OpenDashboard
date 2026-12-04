package dev.opendashboard.team.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserDirectory.Profile;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.shared.EmailAddress;
import dev.opendashboard.shared.UuidV7;
import dev.opendashboard.team.InvitationCreated;
import dev.opendashboard.team.InvitationDelivery;
import dev.opendashboard.team.InvitationStatus;
import dev.opendashboard.team.TeamRole;
import dev.opendashboard.team.application.port.in.InvitationUseCases;
import dev.opendashboard.team.application.port.in.TeamUseCases.TeamView;
import dev.opendashboard.team.domain.Invitation;
import dev.opendashboard.team.domain.TeamMember;
import dev.opendashboard.team.domain.port.out.InvitationRepository;
import dev.opendashboard.team.domain.port.out.TeamRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
class InvitationService implements InvitationUseCases, InvitationDelivery {

    private static final Logger LOGGER = LoggerFactory.getLogger(InvitationService.class);
    private static final Duration LIFETIME = Duration.ofDays(7);
    private static final Duration RATE_WINDOW = Duration.ofHours(24);
    private static final int RATE_LIMIT = 50;

    private final TeamRepository teams;
    private final InvitationRepository invitations;
    private final MembershipAccessPolicy access;
    private final UserDirectory users;
    private final InvitationTokens tokens;
    private final ApplicationEventPublisher events;

    InvitationService(TeamRepository teams, InvitationRepository invitations, MembershipAccessPolicy access,
            UserDirectory users, InvitationTokens tokens, ApplicationEventPublisher events) {
        this.teams = teams;
        this.invitations = invitations;
        this.access = access;
        this.users = users;
        this.tokens = tokens;
        this.events = events;
    }

    @Override
    @Transactional
    public InvitationView createInvitation(UserId actor, UUID teamId, String email, TeamRole role) {
        var actorRole = access.lockForManager(teamId, actor);
        if (actorRole == TeamRole.ADMIN && role == TeamRole.OWNER) {
            throw TeamErrors.forbidden();
        }
        String normalizedEmail = EmailAddress.normalize(email);
        if (hasMemberWithEmail(teamId, normalizedEmail)) {
            throw TeamErrors.alreadyMember();
        }
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        if (invitations.countCreatedAfter(teamId, now.minus(RATE_WINDOW)) >= RATE_LIMIT) {
            throw TeamErrors.rateLimited();
        }

        var inviter = actorProfile(actor);
        invitations.revokePendingForEmail(teamId, normalizedEmail);
        UUID id = UuidV7.generate();
        var invitation = new Invitation(id, teamId, normalizedEmail, role, InvitationStatus.PENDING,
                tokens.hash(tokens.tokenFor(id)), actor.value(), now, now.plus(LIFETIME));
        invitations.add(invitation);
        events.publishEvent(new InvitationCreated(id, inviter.locale()));
        return view(invitation);
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<InvitationView> listInvitations(UserId actor, UUID teamId) {
        access.requireManager(teamId, actor);
        return invitations.findPending(teamId, Instant.now()).stream().map(InvitationService::view).toList();
    }

    @Override
    @Transactional
    public void revokeInvitation(UserId actor, UUID teamId, UUID invitationId) {
        access.lockForManager(teamId, actor);
        var invitation = invitations.findById(invitationId)
                .filter(candidate -> candidate.teamId().equals(teamId)).orElseThrow(TeamErrors::notFound);
        if (invitation.status() == InvitationStatus.PENDING) {
            invitations.changeStatus(invitation, InvitationStatus.REVOKED);
        }
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PreviewView previewInvitation(UserId actor, String token) {
        actorProfile(actor);
        var invitation = invitations.findByTokenHash(tokens.hash(token)).orElseThrow(TeamErrors::notFound);
        if (!invitation.pendingAt(Instant.now())) {
            throw TeamErrors.invitationGone();
        }
        var team = teams.findTeam(invitation.teamId()).orElseThrow(TeamErrors::notFound);
        var inviter = users.findProfile(invitation.invitedBy()).orElseThrow(TeamErrors::notFound);
        return new PreviewView(team.name(), inviter.name(), invitation.email(), invitation.role(), invitation.status(),
                invitation.expiresAt());
    }

    @Override
    @Transactional
    public TeamView acceptInvitation(UserId actor, String token) {
        String hash = tokens.hash(token);
        UUID teamId = invitations.findTeamIdByTokenHash(hash).orElseThrow(TeamErrors::notFound);
        var team = teams.lockTeam(teamId).orElseThrow(TeamErrors::notFound);
        var invitation = invitations.findByTokenHash(hash).orElseThrow(TeamErrors::notFound);
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        if (invitation.expiredAt(now) || invitation.status() == InvitationStatus.REVOKED) {
            throw TeamErrors.invitationGone();
        }
        String email = actorProfile(actor).email();
        if (!invitation.email().equals(EmailAddress.normalize(email))) {
            throw TeamErrors.emailMismatch();
        }
        if (teams.findMember(teamId, actor.value()).isPresent() || hasMemberWithEmail(teamId, invitation.email())) {
            throw TeamErrors.alreadyMember();
        }
        if (invitation.status() != InvitationStatus.PENDING) {
            throw TeamErrors.invitationGone();
        }

        teams.addMember(new TeamMember(teamId, actor.value(), invitation.role(), now));
        invitations.changeStatus(invitation, InvitationStatus.ACCEPTED);
        return TeamView.from(team, invitation.role(), teams.countMembers(teamId));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Details> findPendingInvitation(UUID invitationId) {
        return invitations.findById(invitationId).filter(invitation -> invitation.pendingAt(Instant.now()))
                .flatMap(invitation -> {
                    String token = tokens.tokenFor(invitation.id());
                    if (!invitation.tokenHash().equals(tokens.hash(token))) {
                        LOGGER.warn("Invitation {} email will not be sent because the token no longer matches the configured key.",
                                invitationId);
                        return Optional.empty();
                    }
                    var team = teams.findTeam(invitation.teamId()).orElseThrow(TeamErrors::notFound);
                    var inviter = users.findProfile(invitation.invitedBy()).orElseThrow(TeamErrors::notFound);
                    return Optional.of(new Details(invitation.email(), team.name(), inviter.name(), token));
                });
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Optional<Integer> reserveEmailAttempt(UUID invitationId, int limit) {
        return invitations.reserveEmailAttempt(invitationId, limit);
    }

    private boolean hasMemberWithEmail(UUID teamId, String email) {
        var members = teams.findMembers(teamId).stream().map(TeamMember::userId).toList();
        return users.hasProfileWithEmail(members, email);
    }

    private Profile actorProfile(UserId actor) {
        return users.findProfile(actor.value()).orElseThrow(() ->
                new ApiException(HttpStatus.UNAUTHORIZED, "auth.unauthenticated", "Authentication is required."));
    }

    private static InvitationView view(Invitation invitation) {
        return new InvitationView(invitation.id(), invitation.email(), invitation.role(), invitation.status(),
                invitation.expiresAt(), invitation.invitedBy());
    }
}
