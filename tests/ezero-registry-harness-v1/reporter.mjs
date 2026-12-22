export function summarize(results) {
  const counts = { PASS: 0, FAIL: 0, NOT_RUN: 0 };
  for (const result of results) counts[result.status] = (counts[result.status] ?? 0) + 1;
  return { counts, results };
}
