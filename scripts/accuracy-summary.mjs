#!/usr/bin/env node
/**
 * Print the engine accuracy summary (worst error vs tolerance for every
 * quantity) from lib/accuracy.ts. Exits with code 1 when any check fails.
 *
 *   npm run accuracy
 */
import { computeAccuracy, formatAccuracyTable } from "../lib/accuracy.ts";

const rows = computeAccuracy();
console.log(formatAccuracyTable(rows));
process.exit(rows.every((row) => row.passed) ? 0 : 1);
