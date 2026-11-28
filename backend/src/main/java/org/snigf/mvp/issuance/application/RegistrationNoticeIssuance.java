// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
package org.snigf.mvp.issuance.application;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.snigf.mvp.register.CaseInscriptionRegistered;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Issues the DEMO notice of registration once a case's CREATION or TRANSFER has committed as registered (ADR-042 §6, D27):
 * a second act, in its own transaction, as the conservator whose signature registered it. A failure here never undoes the
 * registration: it is audited by the issuance service, logged, and the case shows "notice not yet issued" until a counter
 * officer of the office asks again ({@code POST /api/v1/cases/{id}/registration-notice}), which issues the same single notice.
 */
@Component
class RegistrationNoticeIssuance {

    private static final Logger log = LoggerFactory.getLogger(RegistrationNoticeIssuance.class);

    private final IssuanceService issuance;

    RegistrationNoticeIssuance(IssuanceService issuance) {
        this.issuance = issuance;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void registered(CaseInscriptionRegistered event) {
        try {
            issuance.issueRegistrationNotice(event.registeredBy(), event.applicationId(), "REGISTRATION");
        } catch (RuntimeException e) {
            log.warn("Notice of registration of case {} not issued now ({}); a counter officer can ask for it again",
                    event.applicationId(), e.getMessage());
        }
    }
}
