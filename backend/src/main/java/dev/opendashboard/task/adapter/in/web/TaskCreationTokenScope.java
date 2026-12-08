package dev.opendashboard.task.adapter.in.web;

import dev.opendashboard.identity.AccessTokenAuthority;
import dev.opendashboard.shared.ApiException;
import dev.opendashboard.task.adapter.in.web.TaskDtos.TaskCreateRequest;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

import java.lang.reflect.Type;

@ControllerAdvice(assignableTypes = TaskController.class)
class TaskCreationTokenScope extends RequestBodyAdviceAdapter {

    @Override
    public boolean supports(MethodParameter parameter, Type targetType,
            Class<? extends HttpMessageConverter<?>> converterType) {
        return targetType == TaskCreateRequest.class;
    }

    @Override
    public Object afterBodyRead(Object body, HttpInputMessage input, MethodParameter parameter, Type targetType,
            Class<? extends HttpMessageConverter<?>> converterType) {
        if (body instanceof TaskCreateRequest request && request.hooks() != null && !request.hooks().isEmpty()) {
            var authentication = SecurityContextHolder.getContext().getAuthentication();
            if (authentication != null && authentication.getAuthorities().stream()
                    .anyMatch(authority -> AccessTokenAuthority.ACCESS_TOKEN.equals(authority.getAuthority()))) {
                throw new ApiException(HttpStatus.FORBIDDEN, "auth.token_scope",
                        "Personal access tokens cannot configure task hooks.");
            }
        }
        return body;
    }
}
