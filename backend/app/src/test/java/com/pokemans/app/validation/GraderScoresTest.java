package com.pokemans.app.validation;

import static org.assertj.core.api.Assertions.assertThat;

import com.pokemans.app.validation.GraderScores.GraderScore;
import com.pokemans.app.validation.GraderScores.Guess;
import com.pokemans.app.validation.GraderScores.Score;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

class GraderScoresTest {

    private static Guess guess(String grader, double predicted, String returned) {
        return new Guess(grader, predicted, returned == null ? null : new BigDecimal(returned));
    }

    private static Score score(int exact, int withinOne, String error) {
        return new Score(exact, withinOne, new BigDecimal(error));
    }

    @Test
    void eachGraderIsScoredBesideAlwaysNineOnItsOwnCards() {
        List<GraderScore> scores = GraderScores.of(List.of(
                guess("CARDGRADE", 8.5, "8"), guess("CARDGRADE", 9, "9"), guess("CARDGRADE", 8, "6"),
                guess(GraderScores.OURS, 9, "9")));

        assertThat(scores).containsExactly(
                // 8.5 folds to the 8 it came back as, and is still half a grade out.
                new GraderScore("CARDGRADE", 3, score(2, 2, "0.833"), score(1, 2, "1.333")),
                new GraderScore("RAWMARK", 1, score(1, 1, "0.000"), score(1, 1, "0.000")));
    }

    @Test
    void aResultWithoutANumberCountsAsZero() {
        assertThat(GraderScores.of(List.of(guess("CARDGRADE", 7, null))))
                .containsExactly(new GraderScore("CARDGRADE", 1, score(0, 0, "7.000"), score(0, 0, "9.000")));
    }

    @Test
    void noGuessesNoRows() {
        assertThat(GraderScores.of(List.of())).isEmpty();
    }
}
