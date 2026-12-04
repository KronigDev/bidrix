/**
 * Fragenauswahl eines Raums. `GameConfig.questionIds` ist eine geordnete Liste von Fragen-IDs aus dem
 * gewählten Set (`null` = alle Fragen in Set-Reihenfolge). Die Engine spielt genau diese Fragen;
 * `GameConfig.shuffleQuestions` mischt sie beim Spielstart deterministisch über `ctx.random`.
 */

/** IDs der Auswahl, die das Set nicht enthält (in Auswahlreihenfolge). */
export function unknownQuestionIds(
  questionIds: readonly string[] | null,
  available: readonly string[],
): string[] {
  if (questionIds === null) return [];
  const known = new Set(available);
  return questionIds.filter((id) => !known.has(id));
}

/**
 * Wendet eine Auswahl auf die Fragen eines Sets an: Reihenfolge der Auswahl, unbekannte IDs werden
 * übersprungen (z. B. wenn eine neuere Set-Version eine Frage entfernt hat). `null` = alle Fragen.
 */
export function selectQuestions<Q extends { id: string }>(
  questions: readonly Q[],
  questionIds: readonly string[] | null,
): Q[] {
  if (questionIds === null) return [...questions];
  const byId = new Map(questions.map((q) => [q.id, q]));
  return questionIds.flatMap((id) => {
    const q = byId.get(id);
    return q ? [q] : [];
  });
}
