// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
package org.snigf.mvp;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.snigf.mvp.identity.IdentityIntegrationTest;
import org.snigf.mvp.identity.domain.BaselineRole;
import org.snigf.mvp.shared.security.Permission;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * Slice 1 design (S1-AC4): every role against every protected endpoint of the slice, as
 * the permission matrix says. A role either passes the access check (any status but 403)
 * or is refused with 403, for each endpoint; the expectation is computed from
 * {@link BaselineRole}, so the matrix, the code and the endpoints cannot drift apart.
 */
class PermissionMatrixIT extends IdentityIntegrationTest {

    /**
     * {@code reach}: EVERYWHERE needs the permission at scope any; SOMEWHERE opens for it at any
     * office (the service then narrows it); TEST_OFFICE for it everywhere or at the test office
     * the request names, where every signed-in role is assigned; OWN for the caller's own
     * records only (an applicant's applications), held by no staff role.
     */
    record Endpoint(String name, Permission permission, Request request, Reach reach) {

        Endpoint(String name, Permission permission, Request request) {
            this(name, permission, request, Reach.EVERYWHERE);
        }

        Endpoint(String name, Permission permission, Request request, boolean somewhere) {
            this(name, permission, request, somewhere ? Reach.SOMEWHERE : Reach.EVERYWHERE);
        }
    }

    /**
     * READ_CASE: the permission everywhere, or for assigned records (a procedure: its office's readers and its assignees);
     * STAGE_RECORDER: any permission that records a procedure stage, at some office (ADR-042).
     */
    enum Reach { EVERYWHERE, SOMEWHERE, TEST_OFFICE, OWN, ASSIGNED, READ_CASE, STAGE_RECORDER }

    private static final List<Permission> STAGE_RECORDING = List.of(Permission.PROCEDURE_STAGE_CADASTRAL, Permission.PROCEDURE_COMMISSION_REPORT,
            Permission.PROCEDURE_STAGE_PUBLISH, Permission.PROCEDURE_STAGE_TITLE);

    static final String UNKNOWN_PARCEL = "/api/v1/parcels/DEMO-PCL-DEMOIT-2026-999999-0";

    @FunctionalInterface
    interface Request {
        AbstractMockHttpServletRequestBuilder<?> build();
    }

    static final UUID SOMEONE = UUID.fromString("00000000-0000-7000-8000-00000000beef");

    static final String JSON = "application/json";
    static final String DECISION = "{\"reason\":\"permission matrix\"}";

    static final List<Endpoint> ENDPOINTS = List.of(
            new Endpoint("GET /admin/users", Permission.ADMIN_ACCOUNT_LIST, () -> get("/api/v1/admin/users")),
            new Endpoint("POST /admin/users/{id}/roles", Permission.ADMIN_ROLE_ASSIGN, () -> post("/api/v1/admin/users/" + SOMEONE + "/roles")
                    .contentType(JSON).content("{\"role\":\"AUDITOR\",\"officeCode\":\"DEMOIT\",\"reason\":\"matrix\"}")),
            new Endpoint("DELETE /admin/users/{id}/roles/{a}", Permission.ADMIN_ROLE_REVOKE, () -> delete("/api/v1/admin/users/" + SOMEONE + "/roles/" + SOMEONE)
                    .contentType(JSON).content(DECISION)),
            new Endpoint("POST /admin/users/{id}/mfa-reset", Permission.ADMIN_MFA_RESET, () -> post("/api/v1/admin/users/" + SOMEONE + "/mfa-reset")
                    .contentType(JSON).content("{\"reason\":\"permission matrix test\"}")),
            new Endpoint("GET /admin/mfa-reset-requests", Permission.ADMIN_MFA_RESET, () -> get("/api/v1/admin/mfa-reset-requests")),
            new Endpoint("GET /identity/reset-confirmations", Permission.IDENTITY_RESET_CONFIRM, () -> get("/api/v1/identity/reset-confirmations"), true),
            new Endpoint("POST /identity/reset-confirmations/{id}/confirm", Permission.IDENTITY_RESET_CONFIRM, () -> post("/api/v1/identity/reset-confirmations/" + SOMEONE + "/confirm")
                    .contentType(JSON).content("{\"identityCheck\":\"matrix\"}"), true),
            new Endpoint("POST /identity/reset-confirmations/{id}/reject", Permission.IDENTITY_RESET_CONFIRM, () -> post("/api/v1/identity/reset-confirmations/" + SOMEONE + "/reject")
                    .contentType(JSON).content(DECISION), true),
            new Endpoint("GET /admin/assignment-requests", Permission.ADMIN_ASSIGNMENT_READ, () -> get("/api/v1/admin/assignment-requests")),
            new Endpoint("POST /admin/assignment-requests/{id}/approve", Permission.ADMIN_ASSIGNMENT_APPROVE, () -> post("/api/v1/admin/assignment-requests/" + SOMEONE + "/approve")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("POST /admin/assignment-requests/{id}/reject", Permission.ADMIN_ASSIGNMENT_APPROVE, () -> post("/api/v1/admin/assignment-requests/" + SOMEONE + "/reject")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("GET /admin/permissions", Permission.ADMIN_ROLE_READ, () -> get("/api/v1/admin/permissions")),
            new Endpoint("GET /admin/roles", Permission.ADMIN_ROLE_READ, () -> get("/api/v1/admin/roles")),
            new Endpoint("GET /admin/role-requests", Permission.ADMIN_ROLE_READ, () -> get("/api/v1/admin/role-requests")),
            new Endpoint("POST /admin/role-requests", Permission.ADMIN_ROLE_DEFINE, () -> post("/api/v1/admin/role-requests")
                    .contentType(JSON).content("{\"kind\":\"RETIRE\",\"roleCode\":\"NO_SUCH_ROLE\",\"reason\":\"permission matrix\"}")),
            new Endpoint("POST /admin/role-requests/{id}/approve", Permission.ADMIN_ROLE_APPROVE, () -> post("/api/v1/admin/role-requests/" + SOMEONE + "/approve")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("POST /admin/role-requests/{id}/reject", Permission.ADMIN_ROLE_APPROVE, () -> post("/api/v1/admin/role-requests/" + SOMEONE + "/reject")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("GET /admin/grants", Permission.ADMIN_GRANT_READ, () -> get("/api/v1/admin/grants")),
            new Endpoint("POST /admin/grants", Permission.ADMIN_GRANT_REQUEST, () -> post("/api/v1/admin/grants")
                    .contentType(JSON).content("{\"userId\":\"" + SOMEONE + "\",\"permission\":\"parcel.read\",\"reason\":\"permission matrix\"}")),
            new Endpoint("POST /admin/grants/{id}/approve", Permission.ADMIN_GRANT_APPROVE, () -> post("/api/v1/admin/grants/" + SOMEONE + "/approve")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("POST /admin/grants/{id}/reject", Permission.ADMIN_GRANT_APPROVE, () -> post("/api/v1/admin/grants/" + SOMEONE + "/reject")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("POST /admin/grants/{id}/revoke", Permission.ADMIN_GRANT_REVOKE, () -> post("/api/v1/admin/grants/" + SOMEONE + "/revoke")
                    .contentType(JSON).content(DECISION)),
            new Endpoint("GET /admin/professionals", Permission.ADMIN_PROFESSIONAL_READ, () -> get("/api/v1/admin/professionals")),
            new Endpoint("GET /admin/professionals/counts", Permission.ADMIN_PROFESSIONAL_READ, () -> get("/api/v1/admin/professionals/counts")),
            new Endpoint("GET /admin/professionals/{unknown}", Permission.ADMIN_PROFESSIONAL_READ, () -> get("/api/v1/admin/professionals/" + SOMEONE)),
            new Endpoint("GET /admin/professional-requests", Permission.ADMIN_PROFESSIONAL_READ, () -> get("/api/v1/admin/professional-requests")),
            new Endpoint("POST /admin/professionals/{unknown}/verification", Permission.ADMIN_PROFESSIONAL_VERIFY, () -> post("/api/v1/admin/professionals/" + SOMEONE + "/verification")
                    .contentType(JSON).content("{}")),
            new Endpoint("POST /admin/professionals/{unknown}/suspension", Permission.ADMIN_PROFESSIONAL_SUSPEND, () -> post("/api/v1/admin/professionals/" + SOMEONE + "/suspension")
                    .contentType(JSON).content("{}")),
            new Endpoint("POST /admin/professionals/{unknown}/requests", Permission.ADMIN_PROFESSIONAL_SUSPEND, () -> post("/api/v1/admin/professionals/" + SOMEONE + "/requests")
                    .contentType(JSON).content("{}")),
            new Endpoint("POST /admin/professional-requests/{unknown}/approval", Permission.ADMIN_PROFESSIONAL_APPROVE, () -> post("/api/v1/admin/professional-requests/" + SOMEONE + "/approval")
                    .contentType(JSON).content("{}")),
            new Endpoint("POST /admin/professional-requests/{unknown}/rejection", Permission.ADMIN_PROFESSIONAL_APPROVE, () -> post("/api/v1/admin/professional-requests/" + SOMEONE + "/rejection")
                    .contentType(JSON).content("{}")),
            new Endpoint("GET /parcels?office=DEMOIT", Permission.PARCEL_READ, () -> get("/api/v1/parcels").param("office", "DEMOIT"),
                    Reach.TEST_OFFICE),
            new Endpoint("POST /parcels", Permission.PARCEL_CREATE, () -> post("/api/v1/parcels").contentType(JSON)
                    .content("{\"officeCode\":\"DEMOIT\",\"locality\":\"Matrix\"}"), Reach.TEST_OFFICE),
            new Endpoint("GET /parcels/{unknown}", Permission.PARCEL_READ, () -> get(UNKNOWN_PARCEL)),
            new Endpoint("GET /parcels/{unknown}/versions/1", Permission.PARCEL_READ, () -> get(UNKNOWN_PARCEL + "/versions/1")),
            new Endpoint("GET /parcels/{unknown}/alerts", Permission.ALERT_REVIEW, () -> get(UNKNOWN_PARCEL + "/alerts")),
            new Endpoint("GET /alerts?office=DEMOIT", Permission.ALERT_REVIEW, () -> get("/api/v1/alerts").param("office", "DEMOIT"),
                    Reach.TEST_OFFICE),
            new Endpoint("GET /alerts/{unknown}", Permission.ALERT_REVIEW, () -> get("/api/v1/alerts/" + SOMEONE)),
            new Endpoint("POST /alerts/{unknown}/resolution", Permission.ALERT_RESOLVE, () -> post("/api/v1/alerts/" + SOMEONE + "/resolution")
                    .contentType(JSON).content("{\"expectedVersion\":0,\"resolution\":\"NO_CONFLICT\",\"note\":\"permission matrix\"}")),
            new Endpoint("POST /parcels/{unknown}/versions", Permission.PARCEL_CORRECT, () -> post(UNKNOWN_PARCEL + "/versions")
                    .contentType(JSON).content("{\"expectedVersion\":1,\"reason\":\"permission matrix\"}")),
            // Procedures (ADR-042, step 3)
            new Endpoint("GET /procedures/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/procedures/" + SOMEONE), Reach.READ_CASE),
            new Endpoint("GET /procedures/{unknown}/files/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/procedures/" + SOMEONE
                    + "/files/" + SOMEONE), Reach.READ_CASE),
            new Endpoint("POST /procedures/{unknown}/stages/CADASTRAL_REVIEW", Permission.PROCEDURE_STAGE_CADASTRAL, () -> multipart("/api/v1/procedures/"
                    + SOMEONE + "/stages/CADASTRAL_REVIEW").file(new org.springframework.mock.web.MockMultipartFile("record", "", "application/json",
                    "{}".getBytes(java.nio.charset.StandardCharsets.UTF_8)))),
            new Endpoint("POST /procedures/{unknown}/stages/COMMISSION_REPORT", Permission.PROCEDURE_COMMISSION_REPORT, () -> multipart("/api/v1/procedures/"
                    + SOMEONE + "/stages/COMMISSION_REPORT").file(new org.springframework.mock.web.MockMultipartFile("record", "", "application/json",
                    "{}".getBytes(java.nio.charset.StandardCharsets.UTF_8)))),
            new Endpoint("GET /procedures/queue", Permission.PROCEDURE_STAGE_CADASTRAL, () -> get("/api/v1/procedures/queue"), Reach.STAGE_RECORDER),
            // Publication and objections (ADR-042, step 4); the public notices are @PublicEndpoint, outside the matrix.
            new Endpoint("POST /procedures/{unknown}/stages/PUBLICATION", Permission.PROCEDURE_STAGE_PUBLISH, () -> multipart("/api/v1/procedures/"
                    + SOMEONE + "/stages/PUBLICATION").file(new org.springframework.mock.web.MockMultipartFile("record", "", "application/json",
                    "{}".getBytes(java.nio.charset.StandardCharsets.UTF_8)))),
            new Endpoint("POST /procedures/{unknown}/objections", Permission.PROCEDURE_OBJECTION_RECORD, () -> multipart("/api/v1/procedures/"
                    + SOMEONE + "/objections").file(new org.springframework.mock.web.MockMultipartFile("objection", "", "application/json",
                    "{}".getBytes(java.nio.charset.StandardCharsets.UTF_8))).header("Idempotency-Key", SOMEONE.toString())),
            new Endpoint("POST /procedures/{unknown}/objections/{unknown}/decision", Permission.PROCEDURE_OBJECTION_DECIDE, () -> post("/api/v1/procedures/"
                    + SOMEONE + "/objections/" + SOMEONE + "/decision").contentType(JSON).content("{\"outcome\":\"DISMISSED\",\"grounds\":\"permission matrix\"}")),
            new Endpoint("POST /procedures/{unknown}/reconsideration", Permission.PROCEDURE_CASE_REOPEN, () -> post("/api/v1/procedures/"
                    + SOMEONE + "/reconsideration").contentType(JSON).content("{\"expectedVersion\":0,\"justification\":\"permission matrix check\"}")),
            new Endpoint("GET /procedures/{unknown}/objections/{unknown}/files/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/procedures/"
                    + SOMEONE + "/objections/" + SOMEONE + "/files/" + SOMEONE), Reach.READ_CASE),
            new Endpoint("GET /procedures/{unknown}/objections/{unknown}/objector", Permission.PROCEDURE_OBJECTION_RECORD, () -> get("/api/v1/procedures/"
                    + SOMEONE + "/objections/" + SOMEONE + "/objector")),
            new Endpoint("GET /procedures/objection-queue", Permission.PROCEDURE_OBJECTION_DECIDE, () -> get("/api/v1/procedures/objection-queue"),
                    Reach.SOMEWHERE),
            new Endpoint("GET /application-types", Permission.APPLICATION_CREATE, () -> get("/api/v1/application-types"), Reach.OWN),
            new Endpoint("GET /applications", Permission.APPLICATION_READ, () -> get("/api/v1/applications"), Reach.OWN),
            new Endpoint("POST /applications", Permission.APPLICATION_CREATE, () -> post("/api/v1/applications").contentType(JSON)
                    .content("{\"typeCode\":\"DEMO_NOTHING\",\"data\":{}}"), Reach.OWN),
            new Endpoint("GET /applications/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/applications/" + SOMEONE), Reach.OWN),
            new Endpoint("PUT /applications/{unknown}", Permission.APPLICATION_CREATE, () -> put("/api/v1/applications/" + SOMEONE)
                    .contentType(JSON).content("{\"expectedVersion\":0,\"data\":{}}"), Reach.OWN),
            new Endpoint("DELETE /applications/{unknown}", Permission.APPLICATION_CREATE, () -> delete("/api/v1/applications/" + SOMEONE)
                    .param("expectedVersion", "0"), Reach.OWN),
            new Endpoint("POST /applications/{unknown}/submission", Permission.APPLICATION_SUBMIT, () -> post("/api/v1/applications/"
                    + SOMEONE + "/submission").contentType(JSON).content("{\"expectedVersion\":0}"), Reach.OWN),
            new Endpoint("GET /applications/{unknown}/documents", Permission.APPLICATION_READ, () -> get("/api/v1/applications/" + SOMEONE
                    + "/documents"), Reach.OWN),
            new Endpoint("POST /applications/{unknown}/documents/{category}", Permission.APPLICATION_CREATE, () -> multipart(
                    "/api/v1/applications/" + SOMEONE + "/documents/DEMO_IDENTITY").file(new MockMultipartFile("file", "a.pdf",
                    "application/pdf", new byte[] {'%', 'P', 'D', 'F'})), Reach.OWN),
            new Endpoint("GET /applications/{unknown}/documents/{v}/content", Permission.APPLICATION_READ, () -> get("/api/v1/applications/"
                    + SOMEONE + "/documents/" + SOMEONE + "/content"), Reach.OWN),
            new Endpoint("POST /applications/{unknown}/response", Permission.APPLICATION_RESPOND, () -> post("/api/v1/applications/"
                    + SOMEONE + "/response").contentType(JSON).content("{\"expectedVersion\":0}"), Reach.OWN),
            new Endpoint("GET /cases?office=DEMOIT", Permission.APPLICATION_READ, () -> get("/api/v1/cases").param("office", "DEMOIT"),
                    Reach.TEST_OFFICE),
            new Endpoint("GET /cases/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE)),
            new Endpoint("GET /cases/{unknown}/documents", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE + "/documents")),
            new Endpoint("GET /cases/{unknown}/documents/{v}/content", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE
                    + "/documents/" + SOMEONE + "/content")),
            new Endpoint("POST /cases/{unknown}/acceptance", Permission.COMPLETENESS_REVIEW, () -> post("/api/v1/cases/" + SOMEONE
                    + "/acceptance").contentType(JSON).content("{\"expectedVersion\":0}")),
            new Endpoint("POST /cases/{unknown}/information-request", Permission.COMPLETENESS_REQUEST_INFO, () -> post("/api/v1/cases/"
                    + SOMEONE + "/information-request").contentType(JSON)
                    .content("{\"expectedVersion\":0,\"categories\":[\"DEMO_IDENTITY\"],\"message\":\"permission matrix\"}")),
            new Endpoint("GET /reviews?stage=REVIEW", Permission.APPLICATION_READ, () -> get("/api/v1/reviews").param("stage", "REVIEW"),
                    Reach.ASSIGNED),
            new Endpoint("GET /reviews/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/reviews/" + SOMEONE), Reach.ASSIGNED),
            new Endpoint("GET /assigned-cases/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/assigned-cases/" + SOMEONE),
                    Reach.ASSIGNED),
            new Endpoint("GET /assigned-cases/{unknown}/documents", Permission.APPLICATION_READ, () -> get("/api/v1/assigned-cases/"
                    + SOMEONE + "/documents"), Reach.ASSIGNED),
            new Endpoint("GET /cases/{unknown}/review", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE + "/review")),
            new Endpoint("POST /reviews/{unknown}/review-claim", Permission.REVIEW_RECOMMEND, () -> post("/api/v1/reviews/" + SOMEONE
                    + "/review-claim"), Reach.ASSIGNED),
            new Endpoint("POST /reviews/{unknown}/recommendation", Permission.REVIEW_RECOMMEND, () -> post("/api/v1/reviews/" + SOMEONE
                    + "/recommendation").contentType(JSON).content("{\"expectedVersion\":0}"), Reach.ASSIGNED),
            new Endpoint("POST /reviews/{unknown}/decision-claim", Permission.DECISION_RECORD, () -> post("/api/v1/reviews/" + SOMEONE
                    + "/decision-claim"), Reach.ASSIGNED),
            new Endpoint("POST /reviews/{unknown}/return", Permission.DECISION_RECORD, () -> post("/api/v1/reviews/" + SOMEONE
                    + "/return").contentType(JSON).content("{\"expectedVersion\":0}"), Reach.ASSIGNED),
            new Endpoint("POST /reviews/{unknown}/decision", Permission.DECISION_RECORD, () -> post("/api/v1/reviews/" + SOMEONE
                    + "/decision").contentType(JSON).content("{\"expectedVersion\":0}"), Reach.ASSIGNED),
            new Endpoint("GET /reports/workload?office=DEMOIT", Permission.REPORT_WORKLOAD, () -> get("/api/v1/reports/workload")
                    .param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /reports/workload/cases?office=DEMOIT", Permission.REPORT_WORKLOAD, () -> get("/api/v1/reports/workload/cases")
                    .param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /applications/{unknown}/payment", Permission.PAYMENT_PAY, () -> get("/api/v1/applications/"
                    + SOMEONE + "/payment"), Reach.OWN),
            new Endpoint("POST /applications/{unknown}/payments", Permission.PAYMENT_PAY, () -> post("/api/v1/applications/"
                    + SOMEONE + "/payments").contentType(JSON).content("{\"scenario\":\"SUCCEED\"}"), Reach.OWN),
            new Endpoint("GET /payments", Permission.PAYMENT_RECONCILE, () -> get("/api/v1/payments")),
            new Endpoint("GET /payments/summary", Permission.PAYMENT_RECONCILE, () -> get("/api/v1/payments/summary")),
            new Endpoint("GET /payments/exceptions", Permission.PAYMENT_RECONCILE, () -> get("/api/v1/payments/exceptions")),
            new Endpoint("POST /payments/exceptions/{unknown}/resolution", Permission.PAYMENT_RECONCILE, () -> post(
                    "/api/v1/payments/exceptions/" + SOMEONE + "/resolution").contentType(JSON)
                    .content("{\"resolution\":\"NO_ACTION\",\"note\":\"Matrix check only\"}")),
            // Issued documents (ADR-039); public verification is @PublicEndpoint, outside the matrix.
            new Endpoint("GET /applications/{unknown}/acknowledgment", Permission.APPLICATION_READ, () -> get("/api/v1/applications/"
                    + SOMEONE + "/acknowledgment"), Reach.OWN),
            new Endpoint("POST /applications/{unknown}/acknowledgment", Permission.APPLICATION_READ, () -> post("/api/v1/applications/"
                    + SOMEONE + "/acknowledgment"), Reach.OWN),
            new Endpoint("GET /applications/{unknown}/acknowledgment/file", Permission.APPLICATION_READ, () -> get("/api/v1/applications/"
                    + SOMEONE + "/acknowledgment/file"), Reach.OWN),
            new Endpoint("GET /cases/{unknown}/acknowledgment", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE
                    + "/acknowledgment")),
            new Endpoint("GET /cases/{unknown}/acknowledgment/file", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE
                    + "/acknowledgment/file")),
            new Endpoint("GET /applications/{unknown}/registration-notice", Permission.APPLICATION_READ, () -> get("/api/v1/applications/"
                    + SOMEONE + "/registration-notice"), Reach.OWN),
            new Endpoint("GET /applications/{unknown}/registration-notice/file", Permission.APPLICATION_READ, () -> get(
                    "/api/v1/applications/" + SOMEONE + "/registration-notice/file"), Reach.OWN),
            new Endpoint("GET /cases/{unknown}/registration-notice", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE
                    + "/registration-notice")),
            new Endpoint("GET /cases/{unknown}/registration-notice/file", Permission.APPLICATION_READ, () -> get("/api/v1/cases/" + SOMEONE
                    + "/registration-notice/file")),
            new Endpoint("POST /cases/{unknown}/registration-notice", Permission.PROCEDURE_DELIVERY_RECORD, () -> post("/api/v1/cases/" + SOMEONE
                    + "/registration-notice")),
            new Endpoint("POST /procedures/{unknown}/delivery", Permission.PROCEDURE_DELIVERY_RECORD, () -> post("/api/v1/procedures/" + SOMEONE
                    + "/delivery").contentType(JSON).content("{\"recipientKind\":\"HOLDER\"}")),
            new Endpoint("POST /procedures/{unknown}/delivery/confirmation", Permission.PROCEDURE_DELIVERY_RECORD, () -> post("/api/v1/procedures/"
                    + SOMEONE + "/delivery/confirmation").contentType(JSON).content("{\"identityNumber\":\"DEMO-ID-1\"}")),
            new Endpoint("POST /procedures/{unknown}/delivery/rejection", Permission.PROCEDURE_DELIVERY_RECORD, () -> post("/api/v1/procedures/"
                    + SOMEONE + "/delivery/rejection").contentType(JSON).content("{\"reason\":\"Recorded for the wrong recipient\"}")),
            new Endpoint("GET /register/titles?office=DEMOIT", Permission.REGISTER_READ, () -> get("/api/v1/register/titles").param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /register/proposals?office=DEMOIT", Permission.REGISTER_READ, () -> get("/api/v1/register/proposals").param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /register/parties?office=DEMOIT", Permission.REGISTER_READ, () -> get("/api/v1/register/parties").param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /register/transactions?office=DEMOIT", Permission.REGISTER_READ, () -> get("/api/v1/register/transactions").param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /register/conflicts?office=DEMOIT", Permission.REGISTER_READ, () -> get("/api/v1/register/conflicts").param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("GET /register/parcels/{unknown}?office=DEMOIT", Permission.REGISTER_READ, () -> get("/api/v1/register/parcels/UNKNOWN").param("office", "DEMOIT"), Reach.TEST_OFFICE),
            new Endpoint("POST /register/parties", Permission.REGISTER_PROPOSE, () -> post("/api/v1/register/parties").contentType(JSON)
                    .content("{\"officeCode\":\"DEMOIT\"}"), Reach.TEST_OFFICE),
            new Endpoint("POST /register/inscriptions", Permission.REGISTER_PROPOSE, () -> post("/api/v1/register/inscriptions").contentType(JSON)
                    .content("{\"officeCode\":\"DEMOIT\",\"expectedVersion\":0}"), Reach.TEST_OFFICE),
            // ADR-042 step 5: an unknown case has no office, so the proposal is refused for everyone; the queue opens at some office.
            new Endpoint("POST /register/cases/{unknown}/creation", Permission.REGISTER_PROPOSE, () -> post("/api/v1/register/cases/" + SOMEONE
                    + "/creation").contentType(JSON).content("{}")),
            // ADR-042 step 6: the TRANSFER from a procedure B case, the same way.
            new Endpoint("POST /register/cases/{unknown}/transfer", Permission.REGISTER_PROPOSE, () -> post("/api/v1/register/cases/" + SOMEONE
                    + "/transfer").contentType(JSON).content("{}")),
            new Endpoint("GET /register/case-queue", Permission.REGISTER_PROPOSE, () -> get("/api/v1/register/case-queue"), Reach.SOMEWHERE),
            // ADR-043 step 5a: an unknown case has no office; reading is open to its assignees as a procedure is.
            new Endpoint("GET /procedures/{unknown}/parties", Permission.APPLICATION_READ, () -> get("/api/v1/procedures/" + SOMEONE + "/parties"),
                    Reach.READ_CASE),
            new Endpoint("GET /procedures/{unknown}/parties/files/{unknown}", Permission.APPLICATION_READ, () -> get("/api/v1/procedures/" + SOMEONE
                    + "/parties/files/" + SOMEONE), Reach.READ_CASE),
            new Endpoint("POST /procedures/{unknown}/parties/files", Permission.APPLICATION_PARTY_RECORD, () -> multipart("/api/v1/procedures/" + SOMEONE
                    + "/parties/files").file(new MockMultipartFile("file", "x.pdf", "application/pdf", new byte[] {'%'})).param("purpose", "MANDATE")),
            new Endpoint("POST /procedures/{unknown}/parties/persons/{unknown}/identity", Permission.APPLICATION_PARTY_RECORD, () -> post(
                    "/api/v1/procedures/" + SOMEONE + "/parties/persons/" + SOMEONE + "/identity").contentType(JSON).content("{}")),
            new Endpoint("POST /procedures/{unknown}/parties/ownership", Permission.APPLICATION_PARTY_RECORD, () -> post("/api/v1/procedures/" + SOMEONE
                    + "/parties/ownership").contentType(JSON).content("{}")),
            new Endpoint("POST /procedures/{unknown}/parties/persons/{unknown}/mandate", Permission.APPLICATION_PARTY_RECORD, () -> post(
                    "/api/v1/procedures/" + SOMEONE + "/parties/persons/" + SOMEONE + "/mandate").contentType(JSON).content("{}")),
            new Endpoint("POST /procedures/{unknown}/parties/checks", Permission.APPLICATION_PARTY_CHECK, () -> post("/api/v1/procedures/" + SOMEONE
                    + "/parties/checks").contentType(JSON).content("{}")),
            new Endpoint("POST /procedures/{unknown}/parties/exceptions", Permission.APPLICATION_PARTY_EXCEPTION, () -> post("/api/v1/procedures/"
                    + SOMEONE + "/parties/exceptions").contentType(JSON).content("{}")),
            new Endpoint("GET /register/cases/{unknown}/evidence", Permission.REGISTER_PROPOSE, () -> get("/api/v1/register/cases/" + SOMEONE
                    + "/evidence")),
            new Endpoint("GET /register/cases/{unknown}/evidence/files/{unknown}", Permission.REGISTER_PROPOSE, () -> get("/api/v1/register/cases/"
                    + SOMEONE + "/evidence/files/" + SOMEONE)),
            // The professional channel (ADR-041 step 4). An unknown title has no office, so the deposit is refused for everyone.
            new Endpoint("GET /professional/titles?number={unknown}", Permission.REGISTER_DEPOSIT_SUBMIT, () -> get("/api/v1/professional/titles")
                    .param("number", "DEMO-TF-DEMOIT-999999-Z"), Reach.SOMEWHERE),
            new Endpoint("POST /professional/deposits {unknown title}", Permission.REGISTER_DEPOSIT_SUBMIT, () -> multipart("/api/v1/professional/deposits")
                    .file(new MockMultipartFile("files", "deed.pdf", "application/pdf", new byte[] {'%'})).param("categories", "DEED")
                    .param("titleId", SOMEONE.toString()).param("kind", "SALE").param("depositorKind", "NATURAL_PERSON").param("depositorName", "DEMO Buyer")
                    .param("depositorIdentityKind", "NATIONAL_ID").param("depositorIdentityNumber", "DEMO-ID-1")),
            new Endpoint("GET /professional/deposits", Permission.REGISTER_DEPOSIT_READ, () -> get("/api/v1/professional/deposits"), Reach.OWN),
            new Endpoint("GET /professional/deposits/{unknown}", Permission.REGISTER_DEPOSIT_READ, () -> get("/api/v1/professional/deposits/" + SOMEONE), Reach.OWN),
            new Endpoint("POST /professional/deposits/{unknown}/withdrawal", Permission.REGISTER_DEPOSIT_WITHDRAW, () -> post("/api/v1/professional/deposits/"
                    + SOMEONE + "/withdrawal").contentType(JSON).content(DECISION), Reach.OWN),
            new Endpoint("GET /professional/deposits/{unknown}/documents", Permission.REGISTER_DEPOSIT_READ, () -> get("/api/v1/professional/deposits/"
                    + SOMEONE + "/documents"), Reach.OWN),
            new Endpoint("POST /professional/deposits/{unknown}/documents", Permission.REGISTER_DEPOSIT_DOCUMENT, () -> multipart("/api/v1/professional/deposits/"
                    + SOMEONE + "/documents").file(new MockMultipartFile("file", "x.pdf", "application/pdf", new byte[] {'%'})).param("category", "OTHER"), Reach.OWN),
            new Endpoint("GET /professional/deposits/{unknown}/documents/{unknown}/content", Permission.REGISTER_DEPOSIT_READ, () -> get(
                    "/api/v1/professional/deposits/" + SOMEONE + "/documents/" + SOMEONE + "/content"), Reach.OWN),
            // Replacement requests (ADR-041 D19): the professional asks and withdraws; a conservator decides on the staff endpoint.
            new Endpoint("POST /professional/deposits/{unknown}/documents/{unknown}/replacement", Permission.REGISTER_DEPOSIT_DOCUMENT, () -> multipart(
                    "/api/v1/professional/deposits/" + SOMEONE + "/documents/" + SOMEONE + "/replacement")
                    .file(new MockMultipartFile("file", "x.pdf", "application/pdf", new byte[] {'%'})).param("reason", "permission matrix"), Reach.OWN),
            new Endpoint("GET /professional/deposits/{unknown}/replacements", Permission.REGISTER_DEPOSIT_READ, () -> get("/api/v1/professional/deposits/"
                    + SOMEONE + "/replacements"), Reach.OWN),
            new Endpoint("POST /professional/deposits/{unknown}/replacements/{unknown}/withdrawal", Permission.REGISTER_DEPOSIT_DOCUMENT, () -> post(
                    "/api/v1/professional/deposits/" + SOMEONE + "/replacements/" + SOMEONE + "/withdrawal").contentType(JSON).content(DECISION), Reach.OWN),
            new Endpoint("GET /professional/deposits/{unknown}/replacements/{unknown}/content", Permission.REGISTER_DEPOSIT_READ, () -> get(
                    "/api/v1/professional/deposits/" + SOMEONE + "/replacements/" + SOMEONE + "/content"), Reach.OWN),
            // Retention and legal holds (ADR-041 D18): an unknown subject or hold answers 404 or 422, never 403, to who may.
            new Endpoint("GET /records/retention-classes", Permission.RECORDS_RETENTION_READ, () -> get("/api/v1/records/retention-classes")),
            new Endpoint("GET /records/holds", Permission.RECORDS_RETENTION_READ, () -> get("/api/v1/records/holds")),
            new Endpoint("GET /records/retention?kind=DEPOSIT_DOCUMENT&id={unknown}", Permission.RECORDS_RETENTION_READ, () -> get("/api/v1/records/retention")
                    .param("kind", "DEPOSIT_DOCUMENT").param("id", SOMEONE.toString())),
            new Endpoint("POST /records/holds {unknown subject}", Permission.RECORDS_HOLD_PLACE, () -> post("/api/v1/records/holds").contentType(JSON)
                    .content("{\"subjectKind\":\"DEPOSIT\",\"subjectId\":\"" + SOMEONE + "\",\"reason\":\"permission matrix\"}")),
            new Endpoint("POST /records/holds/{unknown}/release-requests", Permission.RECORDS_HOLD_RELEASE, () -> post("/api/v1/records/holds/" + SOMEONE
                    + "/release-requests").contentType(JSON).content(DECISION)),
            new Endpoint("POST /records/holds/{unknown}/release-requests/{unknown}/decision", Permission.RECORDS_HOLD_RELEASE, () -> post(
                    "/api/v1/records/holds/" + SOMEONE + "/release-requests/" + SOMEONE + "/decision").contentType(JSON).content("{\"outcome\":\"APPROVED\"}")),
            new Endpoint("GET /issued-documents/{unknown}", Permission.DOCUMENT_ISSUED_MANAGE, () -> get(
                    "/api/v1/issued-documents/SNIGF-ZZZZZZZZZZZZZZZZZZZZZZZZZZ")),
            new Endpoint("POST /issued-documents/{unknown}/revocation", Permission.DOCUMENT_ISSUED_MANAGE, () -> post(
                    "/api/v1/issued-documents/SNIGF-ZZZZZZZZZZZZZZZZZZZZZZZZZZ/revocation").contentType(JSON).content(DECISION)),
            new Endpoint("POST /issued-documents/{unknown}/cancellation", Permission.DOCUMENT_ISSUED_MANAGE, () -> post(
                    "/api/v1/issued-documents/SNIGF-ZZZZZZZZZZZZZZZZZZZZZZZZZZ/cancellation").contentType(JSON).content(DECISION)),
            new Endpoint("POST /issued-documents/{unknown}/reissue", Permission.DOCUMENT_ISSUED_MANAGE, () -> post(
                    "/api/v1/issued-documents/SNIGF-ZZZZZZZZZZZZZZZZZZZZZZZZZZ/reissue").contentType(JSON).content(DECISION)),
            new Endpoint("GET /verification-incidents", Permission.DOCUMENT_INCIDENT_REVIEW, () -> get("/api/v1/verification-incidents")),
            new Endpoint("POST /verification-incidents/{unknown}/resolution", Permission.DOCUMENT_INCIDENT_REVIEW, () -> post(
                    "/api/v1/verification-incidents/" + SOMEONE + "/resolution").contentType(JSON)
                    .content("{\"expectedVersion\":0,\"resolution\":\"REFERRED\",\"note\":\"Matrix check only\"}")),
            new Endpoint("GET /map/backgrounds", Permission.PARCEL_READ, () -> get("/api/v1/map/backgrounds"), true),
            new Endpoint("GET /map/geographic/tiles.pmtiles", Permission.PARCEL_READ, () -> get("/api/v1/map/geographic/tiles.pmtiles"), true),
            // Office-scoped since ADR-038: the database then filters each event by its subjects' offices.
            new Endpoint("GET /audit/events", Permission.AUDIT_EVENT_SEARCH, () -> get("/api/v1/audit/events"), Reach.SOMEWHERE),
            new Endpoint("GET /audit/timeline", Permission.AUDIT_EVENT_SEARCH, () -> get("/api/v1/audit/timeline")
                    .param("type", "APPLICATION").param("id", SOMEONE.toString()), Reach.SOMEWHERE),
            new Endpoint("POST /audit/verify", Permission.AUDIT_CHAIN_VERIFY, () -> post("/api/v1/audit/verify")
                    .contentType(JSON).content("{\"fromPos\":1,\"toPos\":1}")),
            new Endpoint("GET /audit/checkpoints", Permission.AUDIT_CHECKPOINT_LIST, () -> get("/api/v1/audit/checkpoints")),
            new Endpoint("GET /audit/checkpoints/{pos}/file", Permission.AUDIT_CHECKPOINT_DOWNLOAD, () -> get("/api/v1/audit/checkpoints/999999999/file")),
            new Endpoint("GET /audit/checkpoint-keys", Permission.AUDIT_KEY_READ, () -> get("/api/v1/audit/checkpoint-keys")));

    @Test
    void everyStaffRoleGetsExactlyWhatTheMatrixGrantsIt() throws Exception {
        List<String> mismatches = new ArrayList<>();
        for (BaselineRole role : BaselineRole.values()) {
            // Applicants: applicantsReachOnlyTheirOwnRecords. Professionals: activeProfessionalsReachOnlyWhatTheirProfessionGrants.
            if (role == BaselineRole.APPLICANT || role.professional()) {
                continue;
            }
            SignedIn user = signedIn(role.name());
            for (Endpoint endpoint : ENDPOINTS) {
                boolean expected = expected(role, endpoint);
                user.browser().csrf();
                MockHttpServletResponse response = user.browser().send(endpoint.request().build());
                boolean allowed = response.getStatus() != 403;
                if (allowed != expected) {
                    mismatches.add(role + " " + endpoint.name() + ": expected " + (expected ? "allowed" : "403")
                            + ", got " + response.getStatus());
                }
            }
        }
        assertThat(mismatches).isEmpty();
    }

    private static boolean expected(BaselineRole role, Endpoint endpoint) {
        Permission.Scope scope = role.permissions().get(endpoint.permission());
        return switch (endpoint.reach()) {
            case EVERYWHERE -> scope == Permission.Scope.ANY;
            case SOMEWHERE -> scope == Permission.Scope.ANY || scope == Permission.Scope.OFFICE;
            case TEST_OFFICE -> scope == Permission.Scope.ANY || scope == Permission.Scope.OFFICE;
            case OWN -> scope == Permission.Scope.OWN;
            case ASSIGNED -> scope == Permission.Scope.ASSIGNED;
            case READ_CASE -> scope == Permission.Scope.ANY || scope == Permission.Scope.ASSIGNED;
            case STAGE_RECORDER -> STAGE_RECORDING.stream().map(p -> role.permissions().get(p))
                    .anyMatch(s -> s == Permission.Scope.ANY || s == Permission.Scope.OFFICE);
        };
    }

    /**
     * ADR-041: an active notary or surveyor holds only professional permissions, so every staff endpoint
     * refuses them, and of the professional endpoints a notary reaches exactly its own and a surveyor none.
     */
    @Test
    void activeProfessionalsReachOnlyWhatTheirProfessionGrants() throws Exception {
        List<String> mismatches = new ArrayList<>();
        for (BaselineRole role : List.of(BaselineRole.NOTARY, BaselineRole.SWORN_SURVEYOR)) {
            SignedIn professional = activeProfessional(role.name(), "DEMOIT");
            for (Endpoint endpoint : ENDPOINTS) {
                professional.browser().csrf();
                int status = professional.browser().send(endpoint.request().build()).getStatus();
                if ((status != 403) != expected(role, endpoint)) {
                    mismatches.add(role + " " + endpoint.name() + ": expected " + (expected(role, endpoint) ? "allowed" : "403") + ", got " + status);
                }
            }
        }
        assertThat(mismatches).isEmpty();
        assertThat(ENDPOINTS.stream().filter(e -> expected(BaselineRole.NOTARY, e)).count()).as("a notary reaches the professional endpoints only").isEqualTo(11);
    }

    @Test
    void applicantsReachOnlyTheirOwnRecords() throws Exception {
        String email = email();
        Browser applicant = new Browser();
        applicant.register(email, "Matrix Applicant", PASSWORD);
        applicant.login(email, PASSWORD);
        for (Endpoint endpoint : ENDPOINTS) {
            applicant.csrf();
            int status = applicant.send(endpoint.request().build()).getStatus();
            if (endpoint.reach() == Reach.OWN && BaselineRole.APPLICANT.permissions().containsKey(endpoint.permission())) {
                assertThat(status).as(endpoint.name()).isNotEqualTo(403);
            } else {
                assertThat(status).as(endpoint.name()).isEqualTo(403);
            }
        }
    }
}
