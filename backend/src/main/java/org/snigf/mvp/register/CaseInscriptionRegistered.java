// SNIGF/NILGS - Copyright (c) 2026 FLYT.
// Author: Pythagore.
package org.snigf.mvp.register;

import java.util.UUID;

/**
 * Published when a case's CREATION or TRANSFER becomes registered, inside the registering transaction (ADR-042 §6). Listeners
 * that act on it after the commit (the DEMO notice of registration, ADR-039) never change the registration: a failure there
 * leaves the inscription registered.
 *
 * @param registeredBy the conservator whose signature registered it
 */
public record CaseInscriptionRegistered(UUID applicationId, UUID inscriptionId, UUID registeredBy) {
}
