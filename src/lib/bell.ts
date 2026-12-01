import { useEffect, useState } from 'react'
import { doc, getDoc, onSnapshot, Timestamp } from 'firebase/firestore'
import { db } from './firebase'

/**
 * 학급 단체 게임 (12가지 모드 — MODES 참고)
 *  classes/{c}.liveGame = 진행 중인 게임 id
 *  classes/{c}/games/{g}                 : 교사가 진행 (mode·status·문제 번호·시작 시각·공개 결과·줄 위치)
 *  classes/{c}/games/{g}/players/{번호}   : 학생이 참가 (alive·score·team 은 교사 화면이 갱신)
 *  classes/{c}/games/{g}/answers/{번호}__{문제} : 학생 답 한 번 (보기 번호 또는 글자), 채점은 교사 화면
 *
 * 문제 키: 'L2-044-골든벨' (뜻 → 낱말 4지선다) / 'L2-044-적용1#1' (장면 문장의 2번째 빈칸) / 'L2-044-OX'
 *          'L2-044-확장1#0' (비슷한 말) / 'L2-044-적용2#2' (글 속 빈칸) / 'L2-044-한자뜻' · 'L2-044-뜻한자'
 */

export type GameMode =
  | 'bell' | 'sentence' | 'ox' | 'heart' // 살아남기
  | 'chosung' | 'hanja2mean' | 'mean2hanja' | 'synonym' | 'paragraph' | 'treasure' // 점수
  | 'tug' | 'boss' // 함께
/** 탈락 없이 '맞히면 50점 + 빠를수록 최대 50점' 으로 겨루는 모드 */
export const isSpeedMode = (m: GameMode) =>
  m === 'chosung' || m === 'hanja2mean' || m === 'mean2hanja' || m === 'synonym' || m === 'paragraph'
/** 틀리면 바로 탈락하는 모드 (하트 서바이벌은 하트 3개) */
export const eliminates = (m: GameMode) => m === 'bell' || m === 'sentence' || m === 'ox'
/** 살아남기 계열 (탈락·하트, 패자부활 있음) */
export const isSurvival = (m: GameMode) => eliminates(m) || m === 'heart'
export const START_HEARTS = 3

/** 모드별 문제 출처 (items 의 stage · type, 빈칸 번호를 고르는지) */
export const SOURCE: Record<GameMode, { stage: string; type?: string; blanks?: boolean }> = {
  bell: { stage: '골든벨' },
  heart: { stage: '골든벨' },
  treasure: { stage: '골든벨' },
  boss: { stage: '골든벨' },
  tug: { stage: '골든벨' },
  chosung: { stage: '골든벨' },
  sentence: { stage: '적용1', blanks: true },
  synonym: { stage: '확장1', blanks: true },
  paragraph: { stage: '적용2', blanks: true },
  ox: { stage: '게임OX' },
  hanja2mean: { stage: '한자퀴즈', type: 'hanja2mean' },
  mean2hanja: { stage: '한자퀴즈', type: 'mean2hanja' },
}

/** 설정 화면 묶음 */
export const MODE_GROUPS: { title: string; modes: GameMode[] }[] = [
  { title: '🛡 살아남기', modes: ['bell', 'heart', 'ox', 'sentence'] },
  { title: '🏆 점수 겨루기', modes: ['chosung', 'treasure', 'synonym', 'paragraph', 'hanja2mean', 'mean2hanja'] },
  { title: '🤝 함께하기', modes: ['tug', 'boss'] },
]

/** 보물 상자: 맞힌 친구마다 하나 (뒤쪽일수록 드묾) */
export const BOXES = [
  { label: '+10', w: 30, apply: (s: number) => s + 10 },
  { label: '+20', w: 25, apply: (s: number) => s + 20 },
  { label: '+30', w: 18, apply: (s: number) => s + 30 },
  { label: '+50', w: 12, apply: (s: number) => s + 50 },
  { label: '×2', w: 10, apply: (s: number) => Math.max(s * 2, s + 10) },
  { label: '+100', w: 5, apply: (s: number) => s + 100 },
]
export function openBox() {
  let r = Math.random() * BOXES.reduce((n, b) => n + b.w, 0)
  for (const b of BOXES) if ((r -= b.w) < 0) return b
  return BOXES[0]
}
export type BellStatus = 'lobby' | 'question' | 'reveal' | 'ended'
export type BellReveal = {
  answer: number | null // 보기 번호 (초성 스피드는 null)
  answerText: string
  counts: number[]
  out: number
  saved: boolean
  /** 줄다리기: 이번 문제 팀별 정답 수 */
  teamRight?: [number, number]
  /** 초성 스피드: 이번 문제 맞힌 친구 수 · 가장 빠른 친구 */
  fastest?: string | null
  /** 하트 서바이벌: 이번에 하트를 잃은 친구 수 */
  hurt?: number
  /** 보스전: 이번 문제 피해 */
  damage?: number
}
export type BellGame = {
  id: string
  mode: GameMode
  vol: number
  status: BellStatus
  qIndex: number
  questions: string[]
  limitSec: number
  startedAt: number // ms
  reveal: BellReveal | null
  hint: string // 초성 스피드 초성
  rope: number // 줄다리기: -100(노랑) ~ +100(파랑)
  teamScore: [number, number]
  winner: number | null // 줄다리기 이긴 팀
  bossMax: number // 보스전 체력
  bossHp: number
}
export type BellPlayer = {
  id: string
  number: number
  nickname: string
  cat?: string
  alive: boolean
  score: number
  team?: 0 | 1
  /** 하트 서바이벌 (없으면 3) */
  hearts?: number
  /** 보물 상자: 이번 문제에 연 상자 */
  lastBox?: string | null
}

export const MODES: Record<GameMode, { emoji: string; name: string; desc: string; rules: string[] }> = {
  bell: {
    emoji: '🔔',
    name: '골든벨',
    desc: '뜻을 보고 알맞은 낱말 고르기 · 틀리면 탈락',
    rules: ['틀리면 탈락하지만 응원단으로 계속 풀 수 있어요.', '남은 친구가 모두 틀리면 아무도 탈락하지 않아요.', '언제든 🔁 패자부활로 모두 살릴 수 있어요.'],
  },
  sentence: {
    emoji: '📜',
    name: '문장 골든벨',
    desc: '장면 문장의 빈칸에 알맞은 낱말 고르기 · 틀리면 탈락',
    rules: ['교재 ‘장면에 맞는 말’ 문장으로 내요. 검수 완료 문항을 먼저 써요.', '탈락·패자부활 규칙은 골든벨과 같아요.'],
  },
  tug: {
    emoji: '🪢',
    name: '낱말 줄다리기',
    desc: '두 팀으로 나눠 맞힐 때마다 줄을 우리 팀 쪽으로',
    rules: ['그동안의 정답률로 두 팀을 고르게 나눠요.', '팀원 중 맞힌 비율만큼 줄이 당겨져요 (인원이 달라도 공평).', '줄이 끝까지 오거나 문제가 끝나면 승부가 나요. 탈락은 없어요.'],
  },
  chosung: {
    emoji: '⚡',
    name: '초성 스피드',
    desc: '초성과 뜻 힌트를 보고 낱말을 직접 입력',
    rules: ['예: ㄱㄴ + 뜻 → ‘가능’ 을 직접 써요.', '맞히면 50점 + 빨리 낼수록 최대 50점 더.', '탈락은 없어요. 띄어쓰기는 상관없어요.'],
  },
  hanja2mean: {
    emoji: '漢',
    name: '한자 → 뜻',
    desc: '한자 낱말을 보고 알맞은 뜻 고르기',
    rules: ['예: 可能 (可 옳을 가 · 能 능할 능) → ‘할 수 있거나 될 수 있음.’', '맞히면 50점 + 빨리 낼수록 최대 50점 더. 탈락은 없어요.'],
  },
  mean2hanja: {
    emoji: '字',
    name: '뜻 → 한자',
    desc: '뜻과 예문을 보고 알맞은 한자 고르기',
    rules: ['예: ‘할 수 있거나 될 수 있음.’ → 可能', '맞히면 50점 + 빨리 낼수록 최대 50점 더. 탈락은 없어요.'],
  },
  ox: {
    emoji: '⭕',
    name: 'OX 서바이벌',
    desc: '낱말 뜻 설명이 맞으면 O, 틀리면 X · 틀리면 탈락',
    rules: ['예: ‘가능’의 뜻은 ‘할 수 있거나 될 수 있음’이다 → ⭕', '틀리면 탈락, 남은 친구가 모두 틀리면 아무도 탈락하지 않아요.', '🔁 패자부활로 모두 살릴 수 있어요.'],
  },
  heart: {
    emoji: '❤️',
    name: '하트 서바이벌',
    desc: '하트 3개로 시작 · 틀릴 때마다 하트 하나씩',
    rules: ['하트를 다 잃으면 응원단이 돼요. 골든벨보다 기회가 더 있어요.', '남은 친구가 모두 틀리면 아무도 하트를 잃지 않아요.', '🔁 패자부활하면 하트가 다시 3개!'],
  },
  treasure: {
    emoji: '🎁',
    name: '보물 상자',
    desc: '맞히면 보물 상자를 열어 점수를 받아요',
    rules: ['상자에는 +10 · +20 · +30 · +50 · +100 · ×2 가 들어 있어요.', '운이 따르면 뒤에서도 역전할 수 있어요!', '탈락은 없어요.'],
  },
  synonym: {
    emoji: '🔁',
    name: '비슷한 말 스피드',
    desc: '문장 속 밑줄 낱말과 뜻이 비슷한 말 고르기',
    rules: ['교재 ‘비슷한 말 찾기’ 문장으로 내요.', '맞히면 50점 + 빨리 낼수록 최대 50점 더. 탈락은 없어요.'],
  },
  paragraph: {
    emoji: '📖',
    name: '글 빈칸 스피드',
    desc: '교재 글의 ★ 빈칸에 알맞은 말 고르기',
    rules: ['교재 ‘글에 맞는 말’ 글로 내요. 글이 길어서 20초 이상을 권해요.', '맞히면 50점 + 빨리 낼수록 최대 50점 더. 탈락은 없어요.'],
  },
  boss: {
    emoji: '👾',
    name: '협동 보스전',
    desc: '반 전체가 힘을 모아 낱말 몬스터를 물리쳐요',
    rules: ['한 사람이 맞힐 때마다 몬스터 체력이 1씩 줄어요.', '체력은 참가 인원 × 문제 수의 60% (모두 60% 정도 맞히면 승리).', '순위 없이 반 전체가 함께 이기거나 함께 아쉬워해요.'],
  },
}

export const TEAM = [
  { name: '노랑팀', bg: 'bg-star', text: 'text-[#b8860b]', emoji: '🟨' },
  { name: '파랑팀', bg: 'bg-sky', text: 'text-sky-deep', emoji: '🟦' },
] as const

export const OPTION_STYLE = [
  { bg: 'bg-coral', label: '1' },
  { bg: 'bg-sky', label: '2' },
  { bg: 'bg-xp', label: '3' },
  { bg: 'bg-star', label: '4' },
]

const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : 0)

export function useGame(classId: string, gameId: string | null) {
  const [game, setGame] = useState<BellGame | null | undefined>(undefined)
  useEffect(() => {
    if (!gameId) return setGame(null)
    return onSnapshot(doc(db!, 'classes', classId, 'games', gameId), (s) => {
      // 방금 쓴 serverTimestamp 도 바로 쓰도록 추정값 사용
      const g = s.data({ serverTimestamps: 'estimate' })
      setGame(
        g
          ? {
              id: s.id,
              mode: g.mode ?? 'bell',
              vol: g.vol,
              status: g.status,
              qIndex: g.qIndex ?? -1,
              questions: g.questions ?? [],
              limitSec: g.limitSec ?? 20,
              startedAt: ms(g.startedAt),
              reveal: g.reveal ?? null,
              hint: g.hint ?? '',
              rope: g.rope ?? 0,
              teamScore: g.teamScore ?? [0, 0],
              winner: g.winner ?? null,
              bossMax: g.bossMax ?? 0,
              bossHp: g.bossHp ?? 0,
            }
          : null,
      )
    })
  }, [classId, gameId])
  return game
}

/** 학급의 진행 중 게임 id (없으면 null, 불러오는 중 undefined) */
export function useLiveGameId(classId: string | null) {
  const [id, setId] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!classId) return setId(null)
    return onSnapshot(
      doc(db!, 'classes', classId),
      (s) => setId((s.data()?.liveGame as string) ?? null),
      () => setId(null),
    )
  }, [classId])
  return id
}

/* ---------------- 문제 ---------------- */
export function parseKey(key: string) {
  const [itemId, b] = key.split('#')
  return { itemId, blank: b === undefined ? null : Number(b) }
}

type RawItem = { id: string; word_id: string; type?: string; prompt: Record<string, unknown>; options: string[] }
const itemCache = new Map<string, RawItem>()
async function loadItem(itemId: string) {
  const hit = itemCache.get(itemId)
  if (hit) return hit
  const s = await getDoc(doc(db!, 'items', itemId))
  if (!s.exists()) return null
  const it = { id: s.id, ...s.data() } as RawItem
  itemCache.set(itemId, it)
  return it
}

export type Question = {
  key: string
  wordId: string
  /** 골든벨·줄다리기·초성: 뜻 + 빈칸 예문 */
  definition?: string
  example?: string
  /** 문장·글 빈칸: 빈칸이 ★ 인 문장 (비슷한 말은 빈칸 없이 mark 낱말에 밑줄) */
  sentence?: string
  mark?: string
  /** OX: 판단할 문장 */
  statement?: string
  /** 한자 → 뜻: 한자 낱말과 글자별 훈음 */
  hanja?: string
  gloss?: string[]
  options: string[]
  /** 보기가 긴 뜻 문장 (한 줄에 하나) / 보기가 한자 */
  longOptions?: boolean
  hanjaOptions?: boolean
}

const BLANK = /\(\s*\)/g
function sentenceWithBlank(sentences: string[], k: number) {
  let n = 0
  for (const s of sentences) {
    const count = (s.match(BLANK) ?? []).length
    if (k < n + count) {
      let i = 0
      return s.replace(BLANK, () => (n + i++ === k ? '( ★ )' : '(   )'))
    }
    n += count
  }
  return sentences.join(' ')
}

export function useQuestion(key: string | undefined) {
  const [q, setQ] = useState<Question | null>(null)
  useEffect(() => {
    setQ(null)
    if (!key) return
    let alive = true
    const { itemId, blank } = parseKey(key)
    loadItem(itemId).then((it) => {
      if (!alive || !it) return
      const p = it.prompt
      const done = (q: Question) => alive && setQ(q)
      if (it.type === 'ox') return done({ key, wordId: it.word_id, statement: p.statement as string, options: it.options })
      if (it.type === 'paragraph_fill')
        return done({ key, wordId: it.word_id, sentence: sentenceWithBlank([p.text as string], blank ?? 0), options: it.options })
      if (it.type === 'synonym_fill')
        return loadHeadword(it.word_id).then((h) =>
          done({ key, wordId: it.word_id, sentence: (p.sentences as string[])[blank ?? 0], mark: h, options: it.options }),
        )
      setQ(
        it.type === 'hanja2mean'
          ? { key, wordId: it.word_id, hanja: p.hanja as string, gloss: p.gloss as string[], options: it.options, longOptions: true }
          : it.type === 'mean2hanja'
            ? { key, wordId: it.word_id, definition: p.definition as string, example: p.example as string, options: it.options, hanjaOptions: true }
            : blank === null
              ? { key, wordId: it.word_id, definition: p.definition as string, example: p.example as string, options: it.options }
              : { key, wordId: it.word_id, sentence: sentenceWithBlank(p.sentences as string[], blank), options: it.options },
      )
    })
    return () => {
      alive = false
    }
  }, [key])
  return q
}

const headwordCache = new Map<string, string>()
async function loadHeadword(wordId: string) {
  const hit = headwordCache.get(wordId)
  if (hit !== undefined) return hit
  const s = await getDoc(doc(db!, 'words', wordId))
  const h = (s.data()?.headword as string) ?? ''
  headwordCache.set(wordId, h)
  return h
}

/** 교사 화면 전용: 정답 (보기 번호 + 낱말) */
export async function correctFor(key: string): Promise<{ index: number; text: string } | null> {
  const { itemId, blank } = parseKey(key)
  const [it, ans] = await Promise.all([loadItem(itemId), getDoc(doc(db!, 'answers', itemId))])
  const a = ans.data()?.answer as number[] | undefined
  if (!it || !a) return null
  const index = a[blank ?? 0]
  return { index, text: it.options[index] }
}

/* ---------------- 초성 ---------------- */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
export function chosung(word: string) {
  return [...word]
    .map((ch) => {
      const c = ch.charCodeAt(0) - 0xac00
      return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch
    })
    .join('')
}
export const normalizeWord = (s: string) => s.replace(/\s+/g, '').trim()

/** 남은 초 (0.25초마다 갱신) */
export function useCountdown(startedAt: number, limitSec: number, running: boolean) {
  const calc = () => Math.max(0, limitSec - (Date.now() - startedAt) / 1000)
  const [left, setLeft] = useState(calc)
  useEffect(() => {
    setLeft(calc())
    if (!running) return
    const t = setInterval(() => setLeft(calc()), 250)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, limitSec, running])
  return left
}
