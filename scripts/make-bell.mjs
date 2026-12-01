// 단체 게임 문항 만들기: 골든벨(뜻+빈칸 예문 → 낱말) · 한자 퀴즈(한자→뜻, 뜻→한자) 4지선다 · OX 퀴즈
// 사용법: npm run make:bell   (Firestore words 를 읽어 items/{낱말}-골든벨, answers/{…} 에 저장, 여러 번 실행해도 같은 결과)
import { readFileSync } from 'node:fs'
import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const db = getFirestore(initializeApp({ credential: cert(JSON.parse(readFileSync('.secrets/firebase-admin.json', 'utf8'))) }))

// 실행할 때마다 같은 보기가 나오도록 고정 난수
let seed = 20261127
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const shuffle = (a) => {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}
const stemOf = (h) => h.replace(/하다$/, '')
const mask = (text, stem) => text.split(stem).join('○'.repeat(stem.length))

const words = (await db.collection('words').where('level', '==', 2).get()).docs
  .map((d) => ({ id: d.id, ...d.data() }))
  .sort((a, b) => a.seq - b.seq)

const items = []
for (const w of words) {
  const stem = stemOf(w.headword)
  // 예문에 낱말이 들어 있는 뜻을 고른다
  const sense = w.senses.find((s) => s.examples.some((e) => e.includes(stem))) ?? w.senses[0]
  const example = sense.examples.find((e) => e.includes(stem)) ?? ''
  const pool = words.filter(
    (o) => o.book_vol === w.book_vol && o.headword !== w.headword && !o.headword.includes(stem) && !w.headword.includes(stemOf(o.headword)),
  )
  const options = shuffle([w.headword, ...shuffle(pool).slice(0, 3).map((o) => o.headword)])
  items.push({
    id: `${w.id}-골든벨`,
    data: {
      word_id: w.id,
      vol: w.book_vol,
      stage: '골든벨',
      type: 'bell',
      prompt: { definition: mask(sense.definition, stem), example: mask(example, stem) },
      options,
      answer_ready: true,
      verified: false,
    },
    answer: [options.indexOf(w.headword)],
  })
}

// ---------- 한자 퀴즈: '한자 → 뜻' · '뜻 → 한자' (한자가 있는 낱말만) ----------
const HAN = /\p{Script=Han}/u
const firstHanja = (h) => (h ?? '').split('/')[0].trim()
const withHanja = words.filter((w) => HAN.test(firstHanja(w.hanja)))
for (const w of withHanja) {
  const stem = stemOf(w.headword)
  const hanja = firstHanja(w.hanja)
  const sense = w.senses.find((s) => s.examples.some((e) => e.includes(stem))) ?? w.senses[0]
  const example = sense.examples.find((e) => e.includes(stem)) ?? ''
  const pool = shuffle(withHanja.filter((o) => o.book_vol === w.book_vol && o.headword !== w.headword && firstHanja(o.hanja) !== hanja))
  // 뜻 보기: 첫째 뜻 (낱말 자체가 들어 있으면 가림)
  const def = (o) => mask(o.senses[0].definition, stemOf(o.headword))
  const meanOpts = shuffle([def(w), ...pool.slice(0, 3).map(def)])
  items.push({
    id: `${w.id}-한자뜻`,
    data: {
      word_id: w.id, vol: w.book_vol, stage: '한자퀴즈', type: 'hanja2mean',
      prompt: { hanja, gloss: w.hanja_gloss ?? [] }, options: meanOpts, answer_ready: true, verified: false,
    },
    answer: [meanOpts.indexOf(def(w))],
  })
  // 한자 보기: 글자 수가 같은 낱말을 먼저
  const same = pool.filter((o) => [...firstHanja(o.hanja)].length === [...hanja].length)
  const hanOpts = shuffle([hanja, ...[...same, ...pool.filter((o) => !same.includes(o))].slice(0, 3).map((o) => firstHanja(o.hanja))])
  items.push({
    id: `${w.id}-뜻한자`,
    data: {
      word_id: w.id, vol: w.book_vol, stage: '한자퀴즈', type: 'mean2hanja',
      prompt: { definition: mask(sense.definition, stem), example: mask(example, stem) }, options: hanOpts, answer_ready: true, verified: false,
    },
    answer: [hanOpts.indexOf(hanja)],
  })
}

// ---------- OX 퀴즈: '‘낱말’의 뜻은 ‘…’이다' 가 맞으면 O (절반은 같은 권 다른 낱말의 뜻) ----------
for (const w of words) {
  const stem = stemOf(w.headword)
  const truth = rand() < 0.5
  const other = shuffle(words.filter((o) => o.book_vol === w.book_vol && o.headword !== w.headword && !o.senses[0].definition.includes(stem)))[0]
  const def = (truth ? w.senses[0].definition : mask(other.senses[0].definition, stemOf(other.headword))).replace(/.$/, '')
  items.push({
    id: `${w.id}-OX`,
    data: {
      word_id: w.id, vol: w.book_vol, stage: '게임OX', type: 'ox',
      prompt: { headword: w.headword, statement: `‘${w.headword}’의 뜻은 ‘${def}’이다.` },
      options: ['⭕ 맞아요', '❌ 아니에요'], answer_ready: true, verified: false,
    },
    answer: [truth ? 0 : 1],
  })
}

for (let i = 0; i < items.length; i += 200) {
  const b = db.batch()
  for (const it of items.slice(i, i + 200)) {
    b.set(db.doc(`items/${it.id}`), it.data)
    b.set(db.doc(`answers/${it.id}`), { answer: it.answer, word_id: it.data.word_id })
  }
  await b.commit()
}
const bell = items.filter((x) => x.data.stage === '골든벨')
const ox = items.filter((x) => x.data.stage === '게임OX')
console.log(`✔ OX 문항 ${ox.length}개 (O ${ox.filter((x) => x.answer[0] === 0).length} · X ${ox.filter((x) => x.answer[0] === 1).length})`)
console.log(`✔ 한자 퀴즈 문항 ${items.length - bell.length - ox.length}개 (한자→뜻·뜻→한자 각 ${withHanja.length})`)
console.log(`✔ 골든벨 문항 ${bell.length}개 (1권 ${bell.filter((x) => x.data.vol === 1).length} · 2권 ${bell.filter((x) => x.data.vol === 2).length} · 3권 ${bell.filter((x) => x.data.vol === 3).length})`)
console.log('예:', JSON.stringify(items[0].data.prompt), items[0].data.options, '정답', items[0].answer)
process.exit(0)
