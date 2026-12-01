// Limits shared with the API (packages/contracts/limits.json, read by services/contracts.py): one file decides how long
// a formula step or a research fact may be, on both sides.
import limits from '../../../packages/contracts/limits.json';

export const FORMULA = limits.formula;
export const BRIEF = limits.brief;
export const within = (n:number,[low,high]:number[]) => n>=low&&n<=high;
