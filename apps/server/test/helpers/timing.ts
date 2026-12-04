/**
 * Obergrenze für das Warten auf ein erwartetes Ereignis (Socket-Bestätigung, Broadcast, Serverstart-Schritt).
 * Es ist eine Frist, keine Leistungsanforderung: läuft alles normal, kommt das Ereignis nach Millisekunden. Unter
 * Docker-/CPU-Last (parallele Testdateien, andere Container) dauern Transaktionen aber deutlich länger; 3 s reichten
 * dort nachweislich nicht (z. B. 20 serielle Kommandos im Rate-Limit-Test). Muss unter `testTimeout` bleiben.
 */
export const WAIT_MS = 15_000;
