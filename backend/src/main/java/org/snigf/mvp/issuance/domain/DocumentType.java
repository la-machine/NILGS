// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
package org.snigf.mvp.issuance.domain;

/**
 * The kinds of document SNIGF issues, each with its current template version. Only types whose
 * legal basis is established may be added; for now two DEMO types, neither of which establishes a
 * right (ADR-039, ADR-042 §6).
 */
public enum DocumentType {

    /** The application was submitted; states nothing about rights. DEMO, no legal value. */
    DEMO_SUBMISSION_ACKNOWLEDGMENT("ack-demo-1", "SUBMISSION_ACK"),

    /**
     * A case's CREATION or TRANSFER was registered in the DEMO register (ADR-042 §6, D25, D27). Not a land title, not a
     * certificate of ownership, no legal effect. Its subject is the case; its operation key names the inscription.
     */
    DEMO_REGISTRATION_NOTICE("notice-demo-1", "REGISTRATION_NOTICE");

    private final String templateVersion;
    private final String operation;

    DocumentType(String templateVersion, String operation) {
        this.templateVersion = templateVersion;
        this.operation = operation;
    }

    public String templateVersion() {
        return templateVersion;
    }

    /**
     * The operation key of the one issuance of this type for what it records (the application for an acknowledgment, the
     * registered inscription for a notice): retries find it.
     */
    public String operationKey(java.util.UUID recorded) {
        return operation + ":" + recorded;
    }
}
