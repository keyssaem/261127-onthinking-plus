import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, doc, getDocs, onSnapshot, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { PixelCat } from '../../components/pixel'
import { catOf, type CatName } from '../../lib/types'
import { db } from '../../lib/firebase'
import { ago, useNow, type SubmissionRow } from './classData'

type View = 'new' | 'all'

/** 한 문장 쓰기 검토: 👍 잘했어요 / ✏️ 다시 써 볼까? + 한마디 */
export default function Submissions({
  classId,
  rows,
  words,
  cats,
}: {
  classId: string
  rows: SubmissionRow[] | null
  /** 번호 → 학생이 고른 고양이 */
  cats: Record<string, CatName>
  words: Record<string, string>
}) {
  const now = useNow()
  const [view, setView] = useState<View>('new')
  // 갤러리에 올린 문장 id
  const [inGallery, setInGallery] = useState<Set<string>>(new Set())
  useEffect(
    () => onSnapshot(collection(db!, 'classes', classId, 'gallery'), (s) => setInGallery(new Set(s.docs.map((d) => d.id)))),
    [classId],
  )
  if (!rows) return <p className="font-pixel text-ink-soft">불러오는 중…</p>
  const fresh = rows.filter((r) => r.status === '제출')
  const shown = view === 'new' ? fresh : rows

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <button onClick={() => setView('new')} className={`pixel-btn px-4 py-2 font-pixel text-sm ${view === 'new' ? 'primary' : ''}`}>
          새로 온 문장 {fresh.length}
        </button>
        <button onClick={() => setView('all')} className={`pixel-btn px-4 py-2 font-pixel text-sm ${view === 'all' ? 'primary' : ''}`}>
          모두 {rows.length}
        </button>
        <Link to={`/gallery/${classId}`} className="pixel-btn sky ml-auto px-4 py-2 font-pixel text-sm">
          🖼 갤러리 TV로 보기 ({inGallery.size})
        </Link>
      </div>
      {shown.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((s) => (
            <Card key={s.id} s={s} classId={classId} inGallery={inGallery.has(s.id)} headword={words[s.wordId] ?? s.wordId} now={now} cat={cats[s.studentId] ?? catOf(null, Number(s.studentId))} />
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center font-pixel text-sm text-ink-soft">
          {view === 'new' ? '새로 온 문장이 없어요. 모두 확인했어요! ✨' : '아직 제출된 문장이 없어요.'}
        </p>
      )}
    </div>
  )
}

function Card({
  s,
  classId,
  headword,
  now,
  cat,
  inGallery,
}: {
  s: SubmissionRow
  classId: string
  headword: string
  now: number
  cat: CatName
  inGallery: boolean
}) {
  const [feedback, setFeedback] = useState(s.feedback)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function review(status: '확인' | '다시') {
    setBusy(true)
    setErr('')
    try {
      await updateDoc(doc(db!, 'classes', classId, 'submissions', s.id), {
        status,
        feedback: feedback.trim(),
        reviewedAt: serverTimestamp(),
      })
    } catch (e) {
      setErr(String(e))
    }
    setBusy(false)
  }

  /** 갤러리에 이름 없이 사본을 올리거나 내리기 (내리면 받은 ⭐도 지움) */
  async function toggleGallery() {
    setBusy(true)
    setErr('')
    try {
      const ref = doc(db!, 'classes', classId, 'gallery', s.id)
      if (inGallery) {
        const stars = await getDocs(collection(db!, 'classes', classId, 'gallery', s.id, 'stars'))
        const b = writeBatch(db!)
        stars.forEach((d) => b.delete(d.ref))
        b.delete(ref)
        await b.commit()
      } else await setDoc(ref, { text: s.text, wordId: s.wordId, headword, at: serverTimestamp() })
    } catch (e) {
      setErr(String(e))
    }
    setBusy(false)
  }

  const badge =
    s.status === '확인' ? (
      <span className="pixel-chip bg-ok-bg text-xs">👍 확인</span>
    ) : s.status === '다시' ? (
      <span className="pixel-chip bg-bad-bg text-xs">✏️ 다시</span>
    ) : (
      <span className="pixel-chip bg-[#fff4c2] text-xs">NEW</span>
    )

  return (
    <li className="pixel-panel plain p-4">
      <div className="flex items-center gap-2 font-pixel text-sm">
        <PixelCat color={cat} size={2} />
        <b>
          {s.studentId}. {s.nickname}
        </b>
        <span className="text-ink-soft">· ‘{headword}’</span>
        <span className="ml-auto flex items-center gap-2">
          {badge}
          <span className="text-xs text-ink-soft">{ago(s.at, now)}</span>
        </span>
      </div>
      <p className="mt-3 rounded-xl border-2 border-ink bg-white p-3 text-lg leading-relaxed">
        <Highlight text={s.text} word={headword} />
      </p>
      <input
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        maxLength={80}
        placeholder="한마디 (선택) 예: 낱말을 정확하게 썼어요!"
        className="pixel-input mt-3 py-2 font-pixel text-sm"
      />
      <div className="mt-3 flex gap-2">
        <button disabled={busy} onClick={() => review('확인')} className="pixel-btn go flex-1 py-2 font-pixel text-sm">
          👍 잘했어요
        </button>
        <button disabled={busy} onClick={() => review('다시')} className="pixel-btn flex-1 py-2 font-pixel text-sm">
          ✏️ 다시 써 볼까?
        </button>
        <button
          disabled={busy}
          onClick={toggleGallery}
          title="이름 없이 갤러리에 올려 반 친구들이 ⭐를 줄 수 있어요"
          className={`pixel-btn px-3 py-2 font-pixel text-sm ${inGallery ? 'sky' : ''}`}
        >
          {inGallery ? '🖼 올림 ✓' : '🖼 갤러리'}
        </button>
      </div>
      {err && <p className="mt-2 font-pixel text-xs text-bad">{err}</p>}
    </li>
  )
}

/** 문장 속 낱말(‘하다’ 뗀 줄기) 강조 */
function Highlight({ text, word }: { text: string; word: string }) {
  const stem = word.replace(/하다$/, '')
  const i = stem ? text.indexOf(stem) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-star/60 px-0.5">{text.slice(i, i + stem.length)}</mark>
      {text.slice(i + stem.length)}
    </>
  )
}
