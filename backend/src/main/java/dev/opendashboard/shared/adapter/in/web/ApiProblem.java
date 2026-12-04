package dev.opendashboard.shared.adapter.in.web;

import io.swagger.v3.oas.annotations.media.Schema;

import java.net.URI;
import java.util.List;

/** The OpenAPI representation of a Spring ProblemDetail response. */
record ApiProblem(URI type, String title, int status, String detail, URI instance,
                  @Schema(requiredMode = Schema.RequiredMode.REQUIRED) String code, List<FieldError> errors) {

    public record FieldError(String field, String code, String message) {
    }
}
