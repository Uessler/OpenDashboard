package dev.opendashboard.shared.adapter.in.web;

import dev.opendashboard.shared.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.annotation.Order;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

import java.util.List;

@RestControllerAdvice
@Order(-1)
class ProblemDetailAdvice extends ResponseEntityExceptionHandler {

    private static final Logger LOGGER = LoggerFactory.getLogger(ProblemDetailAdvice.class);

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<ApiProblem.FieldError> errors = exception.getBindingResult().getFieldErrors().stream()
                .map(error -> new ApiProblem.FieldError(error.getField(), error.getCode(), error.getDefaultMessage()))
                .toList();

        ProblemDetail problem = ApiException.problem(HttpStatus.BAD_REQUEST, "request.validation_failed",
                "Request validation failed.");
        problem.setProperty("errors", errors);
        return handleExceptionInternal(exception, problem, headers, status, request);
    }

    @Override
    protected ResponseEntity<Object> handleMaxUploadSizeExceededException(MaxUploadSizeExceededException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        return problem(HttpStatus.CONTENT_TOO_LARGE, "attachment.too_large", "The file exceeds 25 MiB.", request);
    }

    @Override
    protected ResponseEntity<Object> createResponseEntity(Object body, HttpHeaders headers, HttpStatusCode status,
            WebRequest request) {
        if (body instanceof ProblemDetail problem) {
            boolean invitationRequest = false;
            if (request instanceof ServletWebRequest servletRequest) {
                String path = servletRequest.getRequest().getRequestURI();
                var instance = ApiException.requestInstance(path);
                invitationRequest = !instance.toString().equals(path);
                problem.setInstance(instance);
            }
            if (problem.getProperties() == null || !problem.getProperties().containsKey("code")) {
                if (invitationRequest) {
                    problem.setDetail(problem.getTitle());
                }
                problem.setProperty("code", switch (status.value()) {
                    case 400 -> "request.invalid";
                    case 401 -> "auth.unauthenticated";
                    case 403 -> "auth.forbidden";
                    case 404 -> "resource.not_found";
                    case 405 -> "request.method_not_allowed";
                    case 406 -> "request.not_acceptable";
                    case 415 -> "request.unsupported_media_type";
                    default -> "request.failed";
                });
            }
            var problemHeaders = new HttpHeaders();
            problemHeaders.putAll(headers);
            problemHeaders.setContentType(MediaType.APPLICATION_PROBLEM_JSON);
            return super.createResponseEntity(body, problemHeaders, status, request);
        }
        return super.createResponseEntity(body, headers, status, request);
    }

    @ExceptionHandler(OptimisticLockingFailureException.class)
    ResponseEntity<Object> handleConflict(WebRequest request) {
        return problem(HttpStatus.CONFLICT, "resource.version_conflict", "The resource has changed.", request);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Object> handleUnexpectedError(Exception exception, WebRequest request) throws Exception {
        if (exception instanceof AuthenticationException || exception instanceof AccessDeniedException) {
            throw exception;
        }
        if (request instanceof ServletWebRequest servletRequest && isInvitationPath(servletRequest)) {
            LOGGER.error("Unhandled invitation API exception of type {}", exception.getClass().getName());
        } else {
            LOGGER.error("Unhandled API exception", exception);
        }
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, "internal.error", "An unexpected error occurred.", request);
    }

    private static boolean isInvitationPath(ServletWebRequest request) {
        String path = request.getRequest().getRequestURI();
        return !ApiException.requestInstance(path).toString().equals(path);
    }

    private ResponseEntity<Object> problem(HttpStatus status, String code, String detail, WebRequest request) {
        return createResponseEntity(ApiException.problem(status, code, detail), HttpHeaders.EMPTY, status, request);
    }
}
