package com.pokemans.app.identity;

import java.time.Instant;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface SellerDecisionRepository extends JpaRepository<SellerDecision, UUID> {

    long countByAutomaticTrueAndDecidedAtGreaterThanEqual(Instant since);
}
