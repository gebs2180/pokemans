package com.pokemans.app.validation;

import com.pokemans.valuation.Grade;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.ToDoubleFunction;
import java.util.stream.Collectors;

/**
 * How close each grader's own number came to the PSA grade, and how close always guessing 9 would have come on
 * the same cards (docs/validation-plan.md, check 1). Most cards people send in come back 8 to 10, so a grader
 * can look accurate while telling us nothing: it has to beat the constant guess. Changes no parameter.
 */
final class GraderScores {

    /** Our own assessment's predicted median, next to the providers' names. */
    static final String OURS = "RAWMARK";
    private static final double ALWAYS = 9;

    /**
     * One grader's number for one card that came back from PSA.
     *
     * @param predicted half grades kept; U is 0
     * @param returned  half grades kept; null for a result without a number ("Authentic"), which counts as U
     */
    record Guess(String grader, double predicted, BigDecimal returned) {
    }

    /**
     * How a set of guesses did. Exact and within one fold half grades down, as the rest of the report does; the
     * mean error is the average distance on the grades as given.
     */
    record Score(int exact, int withinOne, BigDecimal meanAbsoluteError) {
    }

    /**
     * @param n          cards this grader answered before they were graded
     * @param alwaysNine what guessing 9 for every one of the same n cards would have scored
     */
    record GraderScore(String grader, int n, Score score, Score alwaysNine) {
    }

    private GraderScores() {
    }

    /** One row per grader, by name. Graders may have answered different cards, so compare each with its own constant guess. */
    static List<GraderScore> of(List<Guess> guesses) {
        Map<String, List<Guess>> byGrader = guesses.stream()
                .collect(Collectors.groupingBy(Guess::grader, TreeMap::new, Collectors.toList()));
        List<GraderScore> out = new ArrayList<>();
        byGrader.forEach((grader, own) ->
                out.add(new GraderScore(grader, own.size(), score(own, Guess::predicted), score(own, g -> ALWAYS))));
        return out;
    }

    private static Score score(List<Guess> guesses, ToDoubleFunction<Guess> predicted) {
        int exact = 0;
        int withinOne = 0;
        double distance = 0;
        for (Guess g : guesses) {
            double guess = predicted.applyAsDouble(g);
            int apart = Math.abs((int) Math.floor(guess) - ConditionCalibration.returned(g.returned()).number());
            exact += apart == 0 ? 1 : 0;
            withinOne += apart <= 1 ? 1 : 0;
            distance += Math.abs(guess - (g.returned() == null ? Grade.U.number() : g.returned().doubleValue()));
        }
        return new Score(exact, withinOne, BigDecimal.valueOf(distance / guesses.size()).setScale(3, RoundingMode.HALF_UP));
    }
}
