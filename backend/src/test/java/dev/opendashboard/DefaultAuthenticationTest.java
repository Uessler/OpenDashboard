package dev.opendashboard;

import dev.opendashboard.identity.application.port.in.LoginWithGoogle;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"GOOGLE_CLIENT_ID=test-client", "GOOGLE_CLIENT_SECRET=test-secret"})
@AutoConfigureMockMvc
class DefaultAuthenticationTest extends PostgresIntegrationTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private LoginWithGoogle googleLogin;

    @Test
    void resolvesGooglePrincipalToTheInternalUser() throws Exception {
        var user = googleLogin.login(new LoginWithGoogle.GoogleProfile(
                "google-me", " Subject@Example.test ", "Subject", null, "en"));

        mvc.perform(get("/api/me").with(oidcLogin().idToken(token -> token.subject("google-me"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(user.id().toString()))
                .andExpect(jsonPath("$.email").value("subject@example.test"));
    }

    @Test
    void unauthenticatedMeReturnsJsonAndBootstrapsCsrf() throws Exception {
        mvc.perform(get("/api/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(header().doesNotExist("Location"))
                .andExpect(jsonPath("$.status").value(401))
                .andExpect(cookie().exists("XSRF-TOKEN"));
    }

    @Test
    void devLoginHasNoHandlerInTheDefaultProfile() throws Exception {
        var csrf = mvc.perform(get("/api/me"))
                .andExpect(cookie().exists("XSRF-TOKEN"))
                .andReturn().getResponse().getCookie("XSRF-TOKEN");

        mvc.perform(post("/api/dev/login")
                        .with(user("authenticated"))
                        .cookie(csrf)
                        .header("X-XSRF-TOKEN", csrf.getValue())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"someone@example.test","name":"Someone"}
                                """))
                .andExpect(status().isNotFound())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
    }

    @Test
    void googleRedirectUsesTheForwardedOrigin() throws Exception {
        var response = mvc.perform(get("/oauth2/authorization/google")
                        .header("X-Forwarded-Proto", "http")
                        .header("X-Forwarded-Host", "localhost")
                        .header("X-Forwarded-Port", "5173"))
                .andExpect(status().is3xxRedirection())
                .andReturn().getResponse();
        assertThat(URI.create(response.getHeader("Location")).getQuery())
                .contains("redirect_uri=http://localhost:5173/login/oauth2/code/google");
    }
}
