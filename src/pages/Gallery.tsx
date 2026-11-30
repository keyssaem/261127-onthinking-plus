import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore'
import Shell, { PlayerBadge, Spinner } from '../components/Shell'
import { SkyBackground, Star } from '../components/pixel'
import { db } from '../lib/firebase'
import { useStudent } from '../lib/student'

/**
 * 한 문장 갤러리 (이름 없이)
 *  classes/{c}/gallery/{문장id}        : 교사가 고른 문장 사본 {text, wordId, headword, at}
 *  classes/{c}/gallery/{문장id}/stars/{번호} : 학생 ⭐ (한 문장에 한 번)
 *  /gallery            학생: ⭐ 주기
 *  /gallery/:classId   교사: TV에 크게 (⭐ 수 실시간)
 */

export type GalleryItem = { id: string; text: string; wordId: string; headword: string; at: number; stars: string[] }

export function useGallery(classId: string | null) {
  const [items, setItems] = useState<Omit<GalleryItem, 'stars'>[] | null>(null)
  const [stars, setStars] = useState<Record<string, string[]>>({})

  useEffect(() => {
    if (!classId || !db) return
    return onSnapshot(
      collection(db, 'classes', classId, 'gallery'),
      (s) =>
        setItems(
          s.docs
            .map((d) => {
              const g = d.data({ serverTimestamps: 'estimate' })
              return { id: d.id, text: g.text, wordId: g.wordId, headword: g.headword ?? '', at: g.at instanceof Timestamp ? g.at.toMillis() : 0 }
            })
            .sort((a, b) => b.at - a.at),
        ),
      () => setItems([]),
    )
  }, [classId])

  // 문장마다 ⭐ 목록 구독 (갤러리는 많아야 수십 개)
  const ids = (items ?? []).map((i) => i.id).join(',')
  useEffect(() => {
    if (!classId || !db || !ids) return
    const offs = ids.split(',').map((id) =>
      onSnapshot(
        collection(db!, 'classes', classId, 'gallery', id, 'stars'),
        (s) => setStars((m) => ({ ...m, [id]: s.docs.map((d) => d.id) })),
        () => {},
      ),
    )
    return () => offs.forEach((o) => o())
  }, [classId, ids])

  return items ? items.map((i) => ({ ...i, stars: stars[i.id] ?? [] })) : null
}

/** 문장 속 낱말 강조 */
function Mark({ text, word }: { text: string; word: string }) {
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

/** 학생: ⭐ 주기 */
export default function Gallery() {
  const { student, loading } = useStudent()
  const items = useGallery(student?.class_id ?? null)
  const [busy, setBusy] = useState<string | null>(null)

  if (loading) return <Spinner />
  if (!student) return <Navigate to="/join" replace />
  if (student.guest || !student.class_id) return <Navigate to="/learn" replace />

  async function toggle(g: GalleryItem) {
    if (!db || busy) return
    setBusy(g.id)
    const ref = doc(db, 'classes', student!.class_id!, 'gallery', g.id, 'stars', student!.id)
    try {
      if (g.stars.includes(student!.id)) await deleteDoc(ref)
      else await setDoc(ref, { at: serverTimestamp() })
    } catch {
      /* 무시 */
    }
    setBusy(null)
  }

  return (
    <Shell wide right={<PlayerBadge>{`${student.number}번 ${student.nickname}`}</PlayerBadge>}>
      <div className="mb-4 flex items-center gap-3">
        <Link to="/learn" className="pixel-btn px-3 py-1.5 font-pixel text-sm">
          ◀ 목록
        </Link>
        <h1 className="pixel-title font-pixel text-3xl">🖼 우리 반 문장 갤러리</h1>
      </div>
      <p className="pixel-title sm mb-5 font-pixel text-sm">선생님이 고른 멋진 문장이에요. 마음에 드는 문장에 ⭐를 눌러요!</p>
      {!items ? (
        <p className="font-pixel">불러오는 중…</p>
      ) : items.length ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {items.map((g) => {
            const mine = g.stars.includes(student.id)
            return (
              <li key={g.id} className="pixel-panel plain flex flex-col p-5">
                <span className="pixel-chip self-start text-xs">‘{g.headword}’</span>
                <p className="mt-3 flex-1 text-xl leading-relaxed">
                  <Mark text={g.text} word={g.headword} />
                </p>
                <button
                  onClick={() => toggle(g)}
                  disabled={busy === g.id}
                  className={`pixel-btn mt-4 flex items-center justify-center gap-2 py-2 font-pixel ${mine ? 'primary' : ''}`}
                >
                  <Star size={3} dim={!mine} /> {mine ? '⭐ 줬어요' : '⭐ 주기'} · {g.stars.length}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="pixel-panel plain p-6 text-center font-pixel">아직 갤러리에 올라온 문장이 없어요. 한 문장 쓰기를 열심히 해 봐요!</p>
      )}
    </Shell>
  )
}

/** 교사: TV에 크게 (이름 없이, ⭐ 실시간) */
export function GalleryTV() {
  const { classId = '' } = useParams()
  const items = useGallery(classId)
  const [focus, setFocus] = useState<number | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (focus === null || !items?.length) return
      if (e.key === 'ArrowRight') setFocus((f) => ((f ?? 0) + 1) % items.length)
      if (e.key === 'ArrowLeft') setFocus((f) => ((f ?? 0) - 1 + items.length) % items.length)
      if (e.key === 'Escape') setFocus(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus, items])

  if (!items) return <Spinner />
  const one = focus !== null ? items[focus] : null

  return (
    <div className="relative min-h-screen">
      <SkyBackground />
      <div className="relative z-10 mx-auto max-w-6xl p-6">
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <h1 className="pixel-title font-pixel text-5xl">🖼 우리 반 문장 갤러리</h1>
          <span className="pixel-chip text-lg">학생 화면에서 ⭐를 눌러요</span>
          <Link to="/teacher" className="pixel-btn ml-auto px-4 py-2 font-pixel">
            ← 선생님 화면
          </Link>
        </div>
        {one ? (
          <div className="pixel-panel pop mx-auto max-w-4xl p-12 text-center">
            <span className="pixel-chip text-xl">‘{one.headword}’</span>
            <p className="mt-8 text-5xl leading-snug font-bold">
              <Mark text={one.text} word={one.headword} />
            </p>
            <p className="mt-8 flex items-center justify-center gap-3 font-pixel text-4xl">
              <Star size={6} /> {one.stars.length}
            </p>
            <div className="mt-8 flex justify-center gap-3 font-pixel">
              <button onClick={() => setFocus((focus! - 1 + items.length) % items.length)} className="pixel-btn px-5 py-2">
                ◀ 이전
              </button>
              <button onClick={() => setFocus(null)} className="pixel-btn px-5 py-2">
                모두 보기
              </button>
              <button onClick={() => setFocus((focus! + 1) % items.length)} className="pixel-btn go px-5 py-2">
                다음 ▶
              </button>
            </div>
          </div>
        ) : items.length ? (
          <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {items.map((g, i) => (
              <li key={g.id}>
                <button onClick={() => setFocus(i)} className="pixel-panel plain block h-full w-full p-6 text-left hover:-translate-y-1">
                  <span className="pixel-chip text-sm">‘{g.headword}’</span>
                  <p className="mt-4 text-2xl leading-relaxed font-bold">
                    <Mark text={g.text} word={g.headword} />
                  </p>
                  <p className="mt-4 flex items-center gap-2 font-pixel text-2xl">
                    <Star size={4} /> {g.stars.length}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pixel-panel plain p-8 text-center font-pixel text-xl">‘한 문장 검토’에서 🖼 갤러리에 올릴 문장을 골라 주세요.</p>
        )}
      </div>
    </div>
  )
}
