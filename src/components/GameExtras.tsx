import { Sprite } from './pixel'

/* 단체 게임 추가 부품: 협동 보스전 몬스터 · 체력 막대 · 보물 상자 */

/** 낱말 몬스터 (자체 도안) — 체력이 줄면 표정이 바뀜 */
const MONSTER = [
  '......kkkkkkkk......',
  '....kkggggggggkk....',
  '...kggggggggggggk...',
  '..kggwwkggggkwwggk..',
  '..kggwekggggkewggk..',
  '.kgggwwkggggkwwgggk.',
  '.kggggggggggggggggk.',
  'kggggggggggggggggggk',
  'kgggkmmmmmmmmmmkgggk',
  'kgggkmtmtmmtmtmkgggk',
  'kggggkmmmmmmmmkggggk',
  'kgggggkkkkkkkkgggggk',
  '.kggggggggggggggggk.',
  '..kggkggggggggkggk..',
  '..kkk.kkk..kkk.kkk..',
]
const HURT = MONSTER.map((r, y) => (y === 4 ? '..kggxxkggggkxxggk..' : y === 3 ? '..kggkxkggggkxkggk..' : r))

export function BossMonster({ hp, max, size = 10, hit }: { hp: number; max: number; size?: number; hit?: boolean }) {
  const ratio = max ? hp / max : 1
  const body = ratio > 0.5 ? '#8e5cd9' : ratio > 0.2 ? '#d95c8e' : '#7a7a8c'
  return (
    <div className={hit ? 'animate-[shake_0.4s_ease-in-out_2]' : 'bob'}>
      <style>{`@keyframes shake { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-8px) } 75% { transform: translateX(8px) } }`}</style>
      <Sprite
        rows={ratio <= 0.3 ? HURT : MONSTER}
        size={size}
        title="낱말 몬스터"
        palette={{ k: '#1b1b2b', g: body, w: '#ffffff', e: '#1b1b2b', x: '#1b1b2b', m: '#3b0d2b', t: '#ffffff' }}
      />
    </div>
  )
}

export function BossBar({ hp, max, big }: { hp: number; max: number; big?: boolean }) {
  const pct = max ? Math.max(0, (hp / max) * 100) : 0
  return (
    <div className="w-full font-pixel">
      <div className={`flex justify-between ${big ? 'text-xl' : 'text-sm'}`}>
        <span>👾 낱말 몬스터</span>
        <span>
          ❤ {hp} / {max}
        </span>
      </div>
      <div className={`mt-1 overflow-hidden rounded-full border-[3px] border-ink bg-white ${big ? 'h-8' : 'h-5'}`}>
        <div className={`h-full transition-[width] duration-700 ${pct > 50 ? 'bg-[#8e5cd9]' : pct > 20 ? 'bg-coral' : 'bg-heart'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** 보물 상자 (닫힘/열림) */
const CHEST = [
  '..kkkkkkkkkkkk..',
  '.kyyyyyyyyyyyyk.',
  'kybbbbbbbbbbbbyk',
  'kybbbbbbbbbbbbyk',
  'kkkkkkkyykkkkkkk',
  'kybbbbbykkybbbyk',
  'kybbbbbbyybbbbyk',
  'kybbbbbbbbbbbbyk',
  'kyyyyyyyyyyyyyyk',
  '.kkkkkkkkkkkkkk.',
]
export function Chest({ size = 4, open }: { size?: number; open?: boolean }) {
  return (
    <Sprite
      rows={open ? ['....s..s..s.....', '..s..ssss..s....', ...CHEST.slice(2)] : CHEST}
      size={size}
      palette={{ k: '#1b1b2b', y: '#ffc928', b: '#9c5a2e', s: '#fff3a0' }}
    />
  )
}
