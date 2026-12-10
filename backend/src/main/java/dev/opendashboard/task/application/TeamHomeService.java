package dev.opendashboard.task.application;

import dev.opendashboard.identity.UserDirectory;
import dev.opendashboard.identity.UserId;
import dev.opendashboard.task.application.port.in.TeamHomeQuery;
import dev.opendashboard.task.domain.TeamHomeSnapshot;
import dev.opendashboard.task.domain.port.out.TeamHomeRepository;
import dev.opendashboard.team.TeamAccessPolicy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
class TeamHomeService implements TeamHomeQuery {

    private final TeamAccessPolicy teams;
    private final TeamHomeRepository homes;
    private final UserDirectory users;

    TeamHomeService(TeamAccessPolicy teams, TeamHomeRepository homes, UserDirectory users) {
        this.teams = teams;
        this.homes = homes;
        this.users = users;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Home home(UserId actor, UUID teamId) {
        teams.requireMember(teamId, actor);
        var snapshot = homes.read(teamId, actor.value());
        var actors = users.findProfiles(snapshot.activity().stream().map(TeamHomeSnapshot.Activity::actorId).distinct().toList());
        return new Home(snapshot.myTasks(), snapshot.unassignedTasks(), snapshot.boards(), snapshot.activity().stream()
                .map(event -> new Activity(event.id(), event.kind(), TaskService.person(actors, event.actorId()),
                        event.at(), event.taskId(), event.taskNumber(), event.taskTitle(), event.boardId(), event.boardName(),
                        event.field(), event.oldValue(), event.newValue()))
                .toList());
    }
}
