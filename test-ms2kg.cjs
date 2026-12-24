const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const html = fs.readFileSync(path.join(__dirname, 'base.html'), 'utf8')
const scriptStart = html.lastIndexOf('<script>')
const scriptEnd = html.lastIndexOf('</script>')
assert(scriptStart >= 0 && scriptEnd > scriptStart, 'base.html must contain an inline script')
const script = html.slice(scriptStart + '<script>'.length, scriptEnd)

// Match the extraction approach in test81.cjs, but support braces inside strings/comments.
function extractFunction(name) {
  const start = script.indexOf(`function ${name}(`)
  assert(start >= 0, `Missing required function ${name}() in base.html`)
  const brace = script.indexOf('{', start)
  assert(brace >= 0, `Missing body for ${name}()`)
  let depth = 0
  let quote = null
  let escaped = false
  for (let i = brace; i < script.length; i++) {
    const ch = script[i]
    if (quote) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue }
    if (ch === '{') depth++
    if (ch === '}' && --depth === 0) return script.slice(start, i + 1)
  }
  assert.fail(`Unterminated function ${name}()`)
}

// Explicit contract: a finite numeric MS1 decimal odd in the inclusive interval qualifies.
const eligibleCode = extractFunction('ms2KgEligible')
const ms2KgEligible = new Function(`${eligibleCode}; return ms2KgEligible`)()
for (const [odds, expected] of [[2.54, false], [2.55, true], [2.60, true], [2.61, false], [null, false], [undefined, false], ['2.55', false], [NaN, false], [Infinity, false], [0, false]]) {
  assert.equal(ms2KgEligible(odds), expected, `MS1 odds ${String(odds)} eligibility`)
}

// The extracted helper consumes the score distribution as ["home – away", probability]
// rows, matching exact().scores in base.html. This keeps the calculation tied to actual scores.
const probabilityCode = extractFunction('awayWinBttsProbability')
const awayWinBttsProbability = new Function(`${probabilityCode}; return awayWinBttsProbability`)()
const distribution = [
  ['0 – 2', 0.10], // away win + BTTS: excluded, home failed to score
  ['1 – 2', 0.20], // included
  ['2 – 1', 0.30], // home win, excluded
  ['1 – 1', 0.15], // draw, excluded
  ['2 – 3', 0.25]  // included
]
const expectedAwayWinBtts = distribution.reduce((sum, [score, p]) => {
  const [home, away] = score.split(' – ').map(Number)
  return sum + (away > home && home > 0 && away > 0 ? p : 0)
}, 0)
assert.equal(expectedAwayWinBtts, 0.45)
assert.equal(awayWinBttsProbability(distribution), expectedAwayWinBtts)

assert(html.includes('MS2 KG seçeneğini değerlendir'), 'Missing MS2 KG recommendation UI text')
assert(/(?:class=["'][^"']*(?:ms2-kg|ms2Kg|away-win-btts)[^"']*["']|\.(?:ms2-kg|ms2Kg|away-win-btts)\b)/i.test(html), 'Missing MS2 KG CSS class or badge marker')

console.log('MS2 KG checks passed')
