package com.pokemans.app.identity;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface SellerApplicationRepository extends JpaRepository<SellerApplication, UUID> {

    Optional<SellerApplication> findFirstByOrgIdOrderByAttemptDesc(UUID orgId);

    Optional<SellerApplication> findFirstByUserIdOrderByAttemptDesc(UUID userId);

    /** Requests nobody has answered yet, oldest first. */
    @Query("select a from SellerApplication a where not exists (select 1 from SellerDecision d where d.applicationId = a.id) order by a.createdAt")
    List<SellerApplication> findUndecided();

    /** The last requests answered, automatically or not, newest answer first. */
    @Query("select a from SellerApplication a, SellerDecision d where d.applicationId = a.id order by d.decidedAt desc limit 100")
    List<SellerApplication> findRecentlyDecided();
}
