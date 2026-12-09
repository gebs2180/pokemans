package com.pokemans.app.identity;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Self-serve seller sign-up (Zach, 2026-12-09) and the admin's waitlist ({@code /api/admin/**} is admin-only by path in
 * SecurityConfig).
 */
@RestController
class SellerSignupController {

    /**
     * @param trainingOptIn   whether they ticked the optional training opt-in; off unless they did
     * @param trainingVersion the opt-in wording they were shown, when they ticked it
     */
    record StartBody(@NotBlank @Size(max = 200) String orgName, @NotBlank String termsVersion, boolean trainingOptIn,
                     String trainingVersion) {
    }

    record AdmitBody(@NotNull @NotEmpty @Size(max = 200) List<@NotNull UUID> ids) {
    }

    record DeclineBody(@NotBlank @Size(max = 2000) String note) {
    }

    private final SellerSignup signup;

    SellerSignupController(SellerSignup signup) {
        this.signup = signup;
    }

    @GetMapping("/api/me/selling")
    SellerSignup.State state() {
        return signup.state();
    }

    @PostMapping("/api/me/selling")
    @ResponseStatus(HttpStatus.CREATED)
    SellerSignup.State start(@Valid @RequestBody StartBody body) {
        return signup.start(body.orgName(), body.termsVersion(), body.trainingOptIn(), body.trainingVersion());
    }

    @GetMapping("/api/admin/sellers")
    List<SellerSignup.Request> requests() {
        return signup.requests();
    }

    @PostMapping("/api/admin/sellers/admit")
    List<SellerSignup.Request> admitAll(@Valid @RequestBody AdmitBody body) {
        return signup.admitAll(body.ids());
    }

    @PostMapping("/api/admin/sellers/{requestId}/admit")
    SellerSignup.Request admit(@PathVariable UUID requestId) {
        return signup.decide(requestId, true, null);
    }

    @PostMapping("/api/admin/sellers/{requestId}/decline")
    SellerSignup.Request decline(@PathVariable UUID requestId, @Valid @RequestBody DeclineBody body) {
        return signup.decide(requestId, false, body.note());
    }
}
