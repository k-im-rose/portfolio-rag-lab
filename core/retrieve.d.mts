export interface Chunk { id: string; text: string; url: string; section: string }
export interface Doc extends Chunk { vector: number[] }
export interface Hit { chunk: Doc; score: number; method: "vector" | "bm25" }
export const WEAK_COSINE: number;
export function tokenize(text: string, o?: { josa?: boolean }): string[];
export function l2normalize(v: number[]): number[];
export function dot(a: number[], b: number[]): number;
export function vectorSearch(q: number[], docs: Doc[], n?: number): Hit[];
export function hybridSearch(question: string, qVec: number[], docs: Doc[], o?: { nVec?: number; nBm25?: number; josa?: boolean }): { results: Hit[]; weak: boolean; top1: number };
export function formatContext(results: Hit[]): string;
