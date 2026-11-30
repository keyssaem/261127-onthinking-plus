import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { collection, doc, getDoc, getDocs, Timestamp } from 'firebase/firestore'
import { PixelCat } from '../components/pixel'
import { auth, db } from '../lib/firebase'
import { catOf, type CatName, type WordIndexEntry } from '../lib/types'

/**
 * 학기말 성장 리포트 (인쇄 → 'PDF로 저장')
 *  학급 요약 1쪽 + 학생마다 1쪽: 익힌 낱말 · 정답률 · 한자 · 한 문장 · 단체 게임 · 자주 틀린 낱말 · 선생님 한마디
 */

type StudentRep = {
  id: string
  number: number
  nickname: string
  cat: CatName
  touched: number
  mastered: number
  correct: number
  wrong: number
  hanja: string[]
  reviewLeft: number
  reviewedOut: number
  hardWords: { wordId: string; wrong: number }[]
  sentences: number
  sentencesOk: number
  games: number
  bellSurvive: number
  tugWin: number
  gameRight: number // 맞힌 게임 문제 (골든벨·줄다리기)
  speedPoints: number // 초성·한자 스피드 점수 합
  firstAt: number
  lastAt: number
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : 0)
const day = (t: number) => (t ? new Date(t).toLocaleDateString('ko-KR') : '—')

export default function Report() {
  const { classId = '' } = useParams()
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [cls, setCls] = useState<{ name: string; teacher: string } | null | undefined>(undefined)
  const [reps, setReps] = useState<StudentRep[] | null>(null)
  const [words, setWords] = useState<Record<string, string>>({})
  const [gameCount, setGameCount] = useState(0)
  const [onlyActive, setOnlyActive] = useState(true)

  useEffect(() => (auth ? onAuthStateChanged(auth, setUser) : undefined), [])

  useEffect(() => {
    if (!user || user.isAnonymous || !db) return
    ;(async () => {
      const c = await getDoc(doc(db!, 'classes', classId))
      if (!c.exists() || c.data().teacherUid !== user.uid) return setCls(null)
      const t = await getDoc(doc(db!, 'teachers', user.uid))
      setCls({ name: c.data().name, teacher: (t.data()?.name as string) ?? '' })

      const sub = (...p: string[]) => getDocs(collection(db!, 'classes', classId, ...p))
      const [students, progress, submissions, games, idx] = await Promise.all([
        sub('students'),
        sub('progress'),
        sub('submissions'),
        sub('games'),
        getDoc(doc(db!, 'meta', 'wordIndexL2')),
      ])
      const names: Record<string, string> = {}
      for (const w of (idx.data()?.words ?? []) as WordIndexEntry[]) names[w.id] = w.headword
      setWords(names)

      const by = new Map<string, StudentRep>()
      students.forEach((d) => {
        const s = d.data()
        by.set(d.id, {
          id: d.id, number: s.number, nickname: s.nickname, cat: catOf(s.cat, s.number),
          touched: 0, mastered: 0, correct: 0, wrong: 0, hanja: [], reviewLeft: 0, reviewedOut: 0, hardWords: [],
          sentences: 0, sentencesOk: 0, games: 0, bellSurvive: 0, tugWin: 0, gameRight: 0, speedPoints: 0, firstAt: 0, lastAt: 0,
        })
      })
      progress.forEach((d) => {
        const p = d.data()
        const r = by.get(p.studentId)
        if (!r) return
        r.touched++
        if ((p.correct ?? 0) >= 3) r.mastered++
        r.correct += p.correct ?? 0
        r.wrong += p.wrong ?? 0
        for (const h of (p.hanja as string[] | undefined) ?? []) r.hanja.push(h)
        if (p.review) r.reviewLeft++
        if (p.reviewedOut) r.reviewedOut++
        if ((p.wrong ?? 0) > 0) r.hardWords.push({ wordId: p.wordId, wrong: p.wrong })
        const t = ms(p.last_seen)
        r.lastAt = Math.max(r.lastAt, t)
        if (t) r.firstAt = r.firstAt ? Math.min(r.firstAt, t) : t
      })
      submissions.forEach((d) => {
        const s = d.data()
        const r = by.get(s.studentId)
        if (!r) return
        r.sentences++
        if (s.status === '확인') r.sentencesOk++
      })
      // 단체 게임 기록 (끝난 게임만)
      const ended = games.docs.filter((g) => g.data().status === 'ended')
      setGameCount(ended.length)
      const players = await Promise.all(ended.map((g) => getDocs(collection(db!, 'classes', classId, 'games', g.id, 'players'))))
      ended.forEach((g, i) => {
        const gm = g.data()
        players[i].forEach((pd) => {
          const r = by.get(pd.id)
          if (!r) return
          const p = pd.data()
          r.games++
          if (gm.mode === 'bell' || gm.mode === 'sentence') {
            r.gameRight += p.score ?? 0
            if (p.alive) r.bellSurvive++
          } else if (gm.mode === 'tug') {
            r.gameRight += p.score ?? 0
            if (gm.winner !== null && gm.winner !== undefined && p.team === gm.winner) r.tugWin++
          } else r.speedPoints += p.score ?? 0
        })
      })
      const list = [...by.values()].sort((a, b) => a.number - b.number)
      for (const r of list) r.hardWords = r.hardWords.sort((a, b) => b.wrong - a.wrong).slice(0, 5)
      setReps(list)
    })().catch(() => setCls(null))
  }, [user, classId])

  const shown = useMemo(() => (reps ?? []).filter((r) => !onlyActive || r.touched > 0 || r.games > 0), [reps, onlyActive])
  const sum = (f: (r: StudentRep) => number) => shown.reduce((n, r) => n + f(r), 0)

  if (user === undefined || cls === undefined || (cls && !reps))
    return <p className="p-10 text-center font-pixel">리포트 만드는 중…</p>
  if (!user || !cls) return <p className="p-10 text-center font-pixel">이 학급의 선생님만 볼 수 있어요.</p>

  const today = new Date().toLocaleDateString('ko-KR')

  return (
    <div className="report min-h-screen bg-[#eef2f6] print:bg-white">
      <style>{`
        @page { size: A4; margin: 14mm }
        @media print {
          .no-print { display: none !important }
          .sheet { box-shadow: none !important; margin: 0 !important; border: none !important; page-break-after: always; break-after: page }
          .sheet:last-child { page-break-after: auto; break-after: auto }
          body { background: #fff }
        }
      `}</style>

      {/* 도구 줄 (인쇄 안 됨) */}
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b-[3px] border-ink bg-white p-3 font-pixel">
        <Link to="/teacher" className="pixel-btn px-3 py-1.5 text-sm">
          ← 선생님 화면
        </Link>
        <b>📄 {cls.name} 성장 리포트</b>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
          기록이 있는 학생만
        </label>
        <span className="text-xs text-ink-soft">‘선생님 한마디’ 칸을 눌러 적은 뒤 인쇄하세요 (저장되지 않아요)</span>
        <button onClick={() => window.print()} className="pixel-btn go ml-auto px-4 py-2">
          🖨 인쇄 · PDF로 저장
        </button>
      </div>

      {/* 학급 요약 */}
      <Sheet>
        <h1 className="text-2xl font-bold">온생각 퀴즈 월드 · 학급 성장 리포트</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {cls.name} · {cls.teacher} 선생님 · {today} 기준
        </p>
        <div className="mt-6 grid grid-cols-3 gap-3">
          <Box label="참여 학생" value={`${shown.length}명`} />
          <Box label="익힌 낱말 (학생 평균)" value={`${shown.length ? Math.round(sum((r) => r.mastered) / shown.length) : 0}개`} />
          <Box label="전체 정답률" value={`${pct(sum((r) => r.correct), sum((r) => r.correct + r.wrong))}%`} />
          <Box label="따라 쓴 한자 (합계)" value={`${sum((r) => r.hanja.length)}자`} />
          <Box label="한 문장 쓰기 (합계)" value={`${sum((r) => r.sentences)}문장`} />
          <Box label="단체 게임" value={`${gameCount}판`} />
        </div>
        <table className="mt-6 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-ink text-left">
              <th className="py-1">번호</th>
              <th>닉네임</th>
              <th>공부 / 익힘</th>
              <th>정답률</th>
              <th>한자</th>
              <th>한 문장</th>
              <th>게임</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-ink/20">
                <td className="py-1">{r.number}</td>
                <td>{r.nickname}</td>
                <td>
                  {r.touched} / <b>{r.mastered}</b>
                </td>
                <td>{r.correct + r.wrong ? `${pct(r.correct, r.correct + r.wrong)}%` : '—'}</td>
                <td>{r.hanja.length}</td>
                <td>{r.sentences}</td>
                <td>{r.games}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-xs text-ink-soft">익힘 = 정답 3번 이상인 낱말 · 정답률은 혼자 공부 기준 · 게임은 끝까지 진행한 단체 게임 참가 수</p>
      </Sheet>

      {/* 학생별 */}
      {shown.map((r) => (
        <Sheet key={r.id}>
          <div className="flex items-center gap-4">
            <PixelCat color={r.cat} size={4} />
            <div>
              <h2 className="text-2xl font-bold">
                {r.number}번 {r.nickname}
              </h2>
              <p className="text-sm text-ink-soft">
                {cls.name} · 기록 기간 {day(r.firstAt)} ~ {day(r.lastAt)}
              </p>
            </div>
          </div>

          <h3 className="mt-6 border-b-2 border-ink pb-1 font-bold">📚 낱말 공부 (2수준 293개)</h3>
          <div className="mt-3 grid grid-cols-4 gap-3">
            <Box label="공부한 낱말" value={`${r.touched}개`} />
            <Box label="익힌 낱말" value={`${r.mastered}개`} />
            <Box label="정답률" value={r.correct + r.wrong ? `${pct(r.correct, r.correct + r.wrong)}%` : '—'} />
            <Box label="오답 노트 졸업" value={`${r.reviewedOut}개`} sub={r.reviewLeft ? `복습 남음 ${r.reviewLeft}` : undefined} />
          </div>
          <div className="mt-3 h-4 overflow-hidden rounded-full border-2 border-ink bg-white">
            <div className="h-full bg-xp" style={{ width: `${pct(r.mastered, 293)}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink-soft">익힌 낱말 {pct(r.mastered, 293)}%</p>

          <h3 className="mt-6 border-b-2 border-ink pb-1 font-bold">漢 한자 따라 쓰기 · ✉️ 한 문장 쓰기</h3>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl border-2 border-ink p-3">
              <p className="text-sm text-ink-soft">따라 쓴 한자 {r.hanja.length}자</p>
              <p className="mt-1 font-serif text-2xl leading-relaxed tracking-wider">{r.hanja.join(' ') || '—'}</p>
            </div>
            <div className="rounded-xl border-2 border-ink p-3">
              <p className="text-sm text-ink-soft">한 문장 쓰기</p>
              <p className="mt-1 text-2xl">
                {r.sentences}문장 <span className="text-base text-ink-soft">(👍 {r.sentencesOk})</span>
              </p>
            </div>
          </div>

          <h3 className="mt-6 border-b-2 border-ink pb-1 font-bold">🎮 단체 게임</h3>
          <div className="mt-3 grid grid-cols-4 gap-3">
            <Box label="참가" value={`${r.games}판`} />
            <Box label="골든벨 끝까지" value={`${r.bellSurvive}번`} />
            <Box label="줄다리기 승리" value={`${r.tugWin}번`} />
            <Box label="게임에서 맞힘" value={`${r.gameRight}문제`} sub={r.speedPoints ? `스피드 ${r.speedPoints}점` : undefined} />
          </div>

          <h3 className="mt-6 border-b-2 border-ink pb-1 font-bold">🔍 더 연습하면 좋은 낱말</h3>
          <p className="mt-2">
            {r.hardWords.length
              ? r.hardWords.map((h) => `${words[h.wordId] ?? h.wordId}(${h.wrong})`).join(' · ')
              : '틀린 낱말이 없어요 👍'}
          </p>

          <h3 className="mt-6 border-b-2 border-ink pb-1 font-bold">💬 선생님 한마디</h3>
          <div
            contentEditable
            suppressContentEditableWarning
            className="mt-2 min-h-24 rounded-xl border-2 border-dashed border-ink/40 p-3 outline-none focus:border-ink print:border-ink/30"
          />
        </Sheet>
      ))}
    </div>
  )
}

function Sheet({ children }: { children: React.ReactNode }) {
  return (
    <section className="sheet mx-auto my-6 max-w-[210mm] rounded-xl border-2 border-ink bg-white p-8 text-ink shadow-[0_6px_0_0_var(--color-ink)]">
      {children}
    </section>
  )
}

function Box({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border-2 border-ink p-3">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {sub && <p className="text-xs text-ink-soft">{sub}</p>}
    </div>
  )
}
