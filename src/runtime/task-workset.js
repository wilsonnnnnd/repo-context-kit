import { stablePathCompare } from "./stable-sort.js";

// Rank indexed candidates, not source contents. No task match means no guessed files.
export function selectTaskWorkset(task, files, limit = 10) {
    if (!task) return [];
    const text = JSON.stringify({ title: task.title, facts: task.facts ?? task.details ?? {} }).toLowerCase();
    const terms = [...new Set(text.match(/[a-z][a-z0-9_-]{2,}/g) ?? [])]
        .filter(term => !["the", "and", "task", "scope", "requirements", "acceptancecriteria", "goal", "test", "src"].includes(term));
    return (Array.isArray(files) ? files : []).map(file => {
        const name = String(file.path ?? "").toLowerCase();
        const haystack = `${name} ${file.description ?? ""}`.toLowerCase();
        const score = (name && text.includes(name) ? 100 : 0)
            + terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0);
        return { file, score };
    }).filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score || stablePathCompare(a.file.path, b.file.path))
        .slice(0, limit).map(item => item.file);
}
