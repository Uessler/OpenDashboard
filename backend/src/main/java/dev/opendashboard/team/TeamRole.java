package dev.opendashboard.team;

public enum TeamRole {
    OWNER,
    ADMIN,
    MEMBER;

    public boolean canManageTeam() {
        return this == OWNER || this == ADMIN;
    }

    public boolean canRemove(TeamRole targetRole) {
        return this == OWNER || (this == ADMIN && targetRole == MEMBER);
    }
}
