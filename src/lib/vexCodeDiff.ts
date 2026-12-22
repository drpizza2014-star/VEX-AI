import type { VexCodeDiffLine, VexCodeDiffStats } from '../types/vexCode.ts';

const MAX_LCS_CELLS = 1_200_000;

/**
 * Computes a line-level diff between original and modified text.
 * Uses LCS for typical files and falls back to a fast prefix/suffix diff for very large files.
 */
export function computeLineDiff(
  originalText: string,
  modifiedText: string
): { lines: VexCodeDiffLine[]; stats: VexCodeDiffStats } {
  const oldLines = originalText === '' ? [] : originalText.replace(/\r\n/g, '\n').split('\n');
  const newLines = modifiedText === '' ? [] : modifiedText.replace(/\r\n/g, '\n').split('\n');

  if (oldLines.length === 0 && newLines.length === 0) {
    return {
      lines: [],
      stats: { added: 0, removed: 0, unchanged: 0 },
    };
  }

  let prefixLen = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const lines: VexCodeDiffLine[] = [];
  for (let i = 0; i < prefixLen; i++) {
    lines.push({
      type: 'unchanged',
      oldLineNumber: i + 1,
      newLineNumber: i + 1,
      content: oldLines[i],
    });
  }

  const midOld = oldLines.slice(prefixLen, oldLines.length - suffixLen);
  const midNew = newLines.slice(prefixLen, newLines.length - suffixLen);

  if (midOld.length * midNew.length <= MAX_LCS_CELLS) {
    const m = midOld.length;
    const n = midNew.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const width = n + 1;

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[i * width + j] = dp[(i + 1) * width + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * width + j];
          const right = dp[i * width + (j + 1)];
          dp[i * width + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        lines.push({
          type: 'unchanged',
          oldLineNumber: prefixLen + i + 1,
          newLineNumber: prefixLen + j + 1,
          content: midOld[i],
        });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        lines.push({
          type: 'removed',
          oldLineNumber: prefixLen + i + 1,
          newLineNumber: null,
          content: midOld[i],
        });
        i++;
      } else {
        lines.push({
          type: 'added',
          oldLineNumber: null,
          newLineNumber: prefixLen + j + 1,
          content: midNew[j],
        });
        j++;
      }
    }
    while (i < m) {
      lines.push({
        type: 'removed',
        oldLineNumber: prefixLen + i + 1,
        newLineNumber: null,
        content: midOld[i],
      });
      i++;
    }
    while (j < n) {
      lines.push({
        type: 'added',
        oldLineNumber: null,
        newLineNumber: prefixLen + j + 1,
        content: midNew[j],
      });
      j++;
    }
  } else {
    for (let i = 0; i < midOld.length; i++) {
      lines.push({
        type: 'removed',
        oldLineNumber: prefixLen + i + 1,
        newLineNumber: null,
        content: midOld[i],
      });
    }
    for (let j = 0; j < midNew.length; j++) {
      lines.push({
        type: 'added',
        oldLineNumber: null,
        newLineNumber: prefixLen + j + 1,
        content: midNew[j],
      });
    }
  }

  for (let i = 0; i < suffixLen; i++) {
    const oldIdx = oldLines.length - suffixLen + i;
    const newIdx = newLines.length - suffixLen + i;
    lines.push({
      type: 'unchanged',
      oldLineNumber: oldIdx + 1,
      newLineNumber: newIdx + 1,
      content: oldLines[oldIdx],
    });
  }

  const stats: VexCodeDiffStats = { added: 0, removed: 0, unchanged: 0 };
  for (const line of lines) {
    if (line.type === 'added') stats.added++;
    else if (line.type === 'removed') stats.removed++;
    else stats.unchanged++;
  }

  return { lines, stats };
}
