import type { GameMode, Question } from '../lib/bell'

/** 단체 게임 문제 영역 (교사 TV 화면은 big) */
export default function GamePrompt({ q, mode, hint, big }: { q: Question; mode: GameMode; hint: string; big?: boolean }) {
  const label = big ? 'font-pixel text-sm text-ink-soft' : 'font-pixel text-xs text-ink-soft'
  const main = big ? 'mt-3 text-3xl leading-snug font-bold sm:text-4xl' : 'mt-2 text-xl leading-snug font-bold'
  const sub = big ? 'mt-4 font-pixel text-xl text-ink-soft' : 'mt-2 font-pixel text-ink-soft'
  if (q.hanja)
    return (
      <>
        <p className={label}>이 한자 낱말의 뜻은?</p>
        <p className={`${big ? 'mt-3 text-8xl' : 'mt-2 text-6xl'} font-serif tracking-widest`}>{q.hanja}</p>
        {!!q.gloss?.length && (
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {q.gloss.map((g) => (
              <span key={g} className={`pixel-chip bg-[#fff4c2] ${big ? 'text-xl' : 'text-sm'}`}>
                {g}
              </span>
            ))}
          </div>
        )}
      </>
    )
  if (q.statement)
    return (
      <>
        <p className={label}>맞으면 ⭕, 틀리면 ❌</p>
        <p className={main}>{q.statement}</p>
      </>
    )
  if (q.sentence && q.mark) {
    // 비슷한 말: 문장 속 낱말에 밑줄
    const stem = q.mark.replace(/하다$/, '')
    const i = stem ? q.sentence.indexOf(stem) : -1
    return (
      <>
        <p className={label}>밑줄 친 낱말과 뜻이 비슷한 말은?</p>
        <p className={main}>
          {i < 0 ? (
            q.sentence
          ) : (
            <>
              {q.sentence.slice(0, i)}
              <u className="decoration-coral decoration-4 underline-offset-8">{q.sentence.slice(i, i + stem.length)}</u>
              {q.sentence.slice(i + stem.length)}
            </>
          )}
        </p>
      </>
    )
  }
  if (q.sentence)
    return (
      <>
        <p className={label}>★ 자리에 알맞은 낱말은?</p>
        <p className={main}>{q.sentence}</p>
      </>
    )
  return (
    <>
      <p className={label}>
        {mode === 'chosung' ? '초성과 뜻을 보고 낱말을 써요' : mode === 'mean2hanja' ? '이 뜻을 가진 한자 낱말은?' : '이 뜻을 가진 낱말은?'}
      </p>
      {mode === 'chosung' && (
        <p className={`pixel-title font-pixel tracking-[0.3em] ${big ? 'mt-3 text-7xl' : 'mt-2 text-5xl'}`}>{hint}</p>
      )}
      <p className={main}>{q.definition}</p>
      {q.example && <p className={sub}>예) {q.example}</p>}
    </>
  )
}
