package dev.opendashboard.shared;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

import java.net.URI;
import java.util.regex.Pattern;

public class ApiException extends ErrorResponseException {

    private static final Pattern INVITATION_PATH = Pattern.compile("(/api/invitations/)[^/]+");

    public ApiException(HttpStatus status, String code, String detail) {
        super(status, problem(status, code, detail), null);
    }

    public static ProblemDetail problem(HttpStatus status, String code, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty("code", code);
        return problem;
    }

    public static URI requestInstance(String path) {
        return URI.create(INVITATION_PATH.matcher(path).replaceFirst("$1redacted"));
    }
}
