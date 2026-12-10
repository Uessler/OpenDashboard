package dev.opendashboard.shared.adapter.in.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;
import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.util.List;

@RestControllerAdvice
class TextInputValidation extends RequestBodyAdviceAdapter implements WebMvcConfigurer {

    private final JsonMapper json;

    TextInputValidation(JsonMapper json) {
        this.json = json;
    }

    @Override
    public boolean supports(MethodParameter parameter, Type targetType,
            Class<? extends HttpMessageConverter<?>> converterType) {
        return JacksonJsonHttpMessageConverter.class.isAssignableFrom(converterType);
    }

    @Override
    public HttpInputMessage beforeBodyRead(HttpInputMessage input, MethodParameter parameter, Type targetType,
            Class<? extends HttpMessageConverter<?>> converterType) throws IOException {
        // Inspect decoded strings without changing the bytes, coercion rules or DTO passed to Spring MVC.
        byte[] body = input.getBody().readAllBytes();
        var contentType = input.getHeaders().getContentType();
        var charset = contentType == null ? null : contentType.getCharset();
        boolean unicode = charset == null || charset.name().startsWith("UTF-")
                || StandardCharsets.US_ASCII.equals(charset);
        try (var parser = unicode ? json.createParser(body)
                : json.createParser(new InputStreamReader(new ByteArrayInputStream(body), charset))) {
            for (JsonToken token; (token = parser.nextToken()) != null; ) {
                if (token == JsonToken.VALUE_STRING && parser.getString().indexOf(0) >= 0) {
                    String path = parser.streamReadContext().pathAsPointer().toString();
                    throw invalidText(path.isEmpty() ? "body" : path.substring(1));
                }
                if (token == JsonToken.PROPERTY_NAME && parser.currentName().indexOf(0) >= 0) {
                    throw invalidText("body");
                }
            }
        } catch (JacksonException exception) {
            throw new HttpMessageNotReadableException("Could not read JSON.", exception, input);
        }
        return new HttpInputMessage() {
            @Override
            public HttpHeaders getHeaders() {
                return input.getHeaders();
            }

            @Override
            public InputStream getBody() {
                return new ByteArrayInputStream(body);
            }
        };
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                // Avoid making the servlet parse form or multipart bodies before the controller authorizes them.
                if (HttpMethod.GET.matches(request.getMethod()) || HttpMethod.HEAD.matches(request.getMethod())) {
                    request.getParameterMap().forEach((name, values) -> {
                        for (String value : values) {
                            if (value.indexOf(0) >= 0) {
                                throw invalidText(name);
                            }
                        }
                    });
                }
                return true;
            }
        }).addPathPatterns("/api/**");
    }

    private static ErrorResponseException invalidText(String field) {
        var errors = List.of(new ApiProblem.FieldError(field, "NullCharacter", "Must not contain a null character."));
        return new ErrorResponseException(HttpStatus.BAD_REQUEST, ProblemDetailAdvice.validationProblem(errors), null);
    }
}
