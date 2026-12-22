// Pronunciation rules: static read-only data (data-rules.js, generated from
// english-studio/data/rules.json). Ported from api/rules.py.
import data from "./data-rules.js";

export function rulesData() {
  return data;
}

// Same counting as count_entries() in api/rules.py: table rows plus
// list/steps/checklist/pairs items across chapters, plus letter rows.
function countEntries(d) {
  let total = 0, tables = 0;
  for (const ch of d.chapters || []) {
    for (const block of ch.blocks || []) {
      if (block.type === "table") {
        tables += 1;
        total += (block.rows || []).length;
      } else if (["list", "steps", "checklist", "pairs"].includes(block.type)) {
        total += (block.items || []).length;
      }
    }
  }
  for (const item of d.letters || []) total += (item.rows || []).length;
  return { total, tables };
}

export function rulesSummary() {
  const { total, tables } = countEntries(data);
  return {
    letters: (data.letters || []).length,
    phonemes: ((data.meta || {}).phonemes || []).length,
    chapters: (data.chapters || []).length,
    tables,
    entries: total,
  };
}
