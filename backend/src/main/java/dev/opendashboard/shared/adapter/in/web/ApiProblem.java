package dev.opendashboard.shared.adapter.in.web;

import java.net.URI;
import java.util.List;

/** The OpenAPI representation of a Spring ProblemDetail response. */
record ApiProblem(URI type, String title, int status, String detail, URI instance, List<FieldError> errors) {

    public record FieldError(String field, String code, String message) {
    }
}
