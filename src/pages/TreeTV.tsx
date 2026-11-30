import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { doc, onSnapshot } from 'firebase/firestore'
import { SkyBackground } from '../components/pixel'
import { PixelTree } from '../components/ClassTree'
import { db } from '../lib/firebase'
import { STAGE_NAME, treeStage, useTree } from '../lib/tree'

/** 학급 나무 TV 모드: 칠판 화면에 크게, 목표를 넘기면 축하 화면 */
export default function TreeTV() {
  const { classId = '' } = useParams()
  const { count, goal } = useTree(classId)
  const [name, setName] = useState('')
  const [celebrate, setCelebrate] = useState(false)
  const [seen, setSeen] = useState(false) // 이번 화면에서 축하를 이미 보여 줬는지

  useEffect(() => {
    if (!db) return
    return onSnapshot(doc(db, 'classes', classId), (s) => setName((s.data()?.name as string) ?? ''), () => {})
  }, [classId])

  const c = count ?? 0
  const reached = count !== null && c >= goal
  // 목표를 처음 넘는 순간(또는 이미 넘은 상태로 열었을 때) 한 번 축하
  useEffect(() => {
    if (reached && !seen) {
      setCelebrate(true)
      setSeen(true)
    }
  }, [reached, seen])

  const stage = treeStage(c, goal)
  const pct = Math.min(100, Math.round((c / goal) * 100))
  const size = typeof window !== 'undefined' ? Math.max(8, Math.min(22, Math.floor(Math.min(window.innerWidth * 0.5, window.innerHeight * 0.62) / 24))) : 14

  return (
    <div className="relative min-h-screen overflow-hidden">
      <SkyBackground />
      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="pixel-title sm font-pixel text-2xl">{name} 우리 반 나무</p>
        <div className={stage === 5 ? 'bob' : ''}>
          <PixelTree count={c} goal={goal} size={size} />
        </div>
        <p className="pixel-title font-pixel text-5xl">{STAGE_NAME[stage]}</p>
        <div className="w-full max-w-2xl">
          <div className="flex justify-between font-pixel text-xl">
            <span className="pixel-chip text-lg">이번 주 함께 맞힌 문제 {c}개</span>
            <span className="pixel-chip text-lg">목표 {goal}</span>
          </div>
          <div className="mt-3 h-8 overflow-hidden rounded-full border-4 border-ink bg-white">
            <div className="h-full bg-xp transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-3 font-pixel text-lg text-ink">
            {reached ? '🍎 목표 달성! 더 맞히면 열매가 늘어나요' : `목표까지 ${goal - c}문제 남았어요! 혼자 공부와 단체 게임 모두 쌓여요`}
          </p>
        </div>
        <div className="mt-2 flex gap-2">
          {reached && (
            <button onClick={() => setCelebrate(true)} className="pixel-btn go px-4 py-2 font-pixel">
              🎉 다시 축하하기
            </button>
          )}
          <Link to="/teacher" className="pixel-btn px-4 py-2 font-pixel">
            ← 선생님 화면
          </Link>
        </div>
      </div>
      {celebrate && <Celebration goal={goal} onClose={() => setCelebrate(false)} />}
    </div>
  )
}

/** 축하 화면: 픽셀 색종이가 떨어짐 */
function Celebration({ goal, onClose }: { goal: number; onClose: () => void }) {
  const bits = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 2.5,
        dur: 2.5 + Math.random() * 2.5,
        size: 8 + Math.floor(Math.random() * 3) * 4,
        color: ['#ffc928', '#5fd35a', '#e8323c', '#5cc2f2', '#ff8a3d', '#ffffff'][i % 6],
      })),
    [],
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div role="dialog" aria-label="목표 달성 축하" onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-ink/55">
      <style>{`@keyframes fall { from { transform: translateY(-10vh) rotate(0deg) } to { transform: translateY(110vh) rotate(540deg) } }`}</style>
      {bits.map((b, i) => (
        <span
          key={i}
          className="absolute top-0"
          style={{
            left: `${b.left}%`,
            width: b.size,
            height: b.size,
            background: b.color,
            boxShadow: '0 0 0 2px #1b1b2b',
            animation: `fall ${b.dur}s linear ${b.delay}s infinite`,
          }}
        />
      ))}
      <div className="pixel-panel pop relative mx-4 max-w-xl p-8 text-center">
        <p className="text-6xl">🎉🌳🍎</p>
        <p className="pixel-title mt-4 font-pixel text-5xl leading-tight">이번 주 목표 달성!</p>
        <p className="mt-4 font-pixel text-2xl">우리 반이 함께 {goal}문제를 맞혔어요</p>
        <p className="mt-2 font-pixel text-lg text-ink-soft">모두 정말 잘했어요! 다음 주에도 나무를 키워 봐요</p>
        <p className="mt-6 font-pixel text-sm text-ink-soft">화면을 누르면 닫혀요</p>
      </div>
    </div>
  )
}
