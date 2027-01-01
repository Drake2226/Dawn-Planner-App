<template>
  <svg
    class="companion-avatar"
    :width="size"
    :height="size"
    viewBox="0 0 200 200"
    role="img"
    :aria-label="label"
  >
    <defs>
      <radialGradient id="ca-aura" cx="50%" cy="55%" r="55%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.75" />
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Scene backdrop -->
    <template v-if="scene === 'meadow'">
      <rect x="0" y="0" width="200" height="200" rx="36" fill="#e6f4dd" />
      <circle cx="158" cy="42" r="20" fill="#ffe38f" opacity="0.85" />
      <ellipse cx="46" cy="190" rx="86" ry="42" fill="#c7e4b8" />
      <ellipse cx="168" cy="194" rx="76" ry="38" fill="#b6dba6" />
      <circle cx="40" cy="150" r="5" fill="#f7c8d8" />
      <circle cx="166" cy="148" r="4" fill="#fff2b8" />
    </template>
    <template v-else-if="scene === 'night'">
      <rect x="0" y="0" width="200" height="200" rx="36" fill="#303459" />
      <circle cx="150" cy="44" r="18" fill="#fff0bf" />
      <circle cx="142" cy="38" r="16" fill="#303459" opacity="0.9" />
      <circle v-for="star in nightStars" :key="star.id" :cx="star.x" :cy="star.y" :r="star.r" fill="#fdf4c7" opacity="0.85" />
      <ellipse cx="100" cy="196" rx="110" ry="26" fill="#3d426d" />
    </template>
    <template v-else-if="scene === 'sunrise'">
      <rect x="0" y="0" width="200" height="200" rx="36" fill="#ffe9d2" />
      <circle cx="100" cy="168" r="74" fill="#ffd3a8" opacity="0.7" />
      <circle cx="100" cy="168" r="48" fill="#ffe4a8" opacity="0.85" />
      <ellipse cx="100" cy="204" rx="120" ry="34" fill="#f6c1a0" />
    </template>
    <template v-else>
      <rect x="0" y="0" width="200" height="200" rx="36" fill="var(--surface-muted, #f6efe8)" />
      <circle cx="100" cy="108" r="78" fill="url(#ca-aura)" />
    </template>

    <g :class="animationClass">
      <!-- Stage halo -->
      <circle
        v-if="stage === 'radiant'"
        cx="100"
        cy="112"
        r="72"
        fill="none"
        stroke="#ffd76a"
        stroke-width="3"
        stroke-dasharray="5 8"
        opacity="0.85"
      />
      <circle
        v-else-if="stage === 'grown'"
        cx="100"
        cy="116"
        r="66"
        fill="none"
        stroke="#ffffff"
        stroke-width="2"
        opacity="0.45"
      />

      <!-- Ground shadow -->
      <ellipse cx="100" cy="174" :rx="stage === 'baby' ? 42 : 50" ry="9" fill="rgba(60, 46, 40, 0.12)" />

      <!-- Back accessory -->
      <g v-if="accessories.back === 'wings'">
        <ellipse cx="52" cy="126" rx="26" ry="15" fill="#f1ecff" stroke="#d5c9f5" stroke-width="2" transform="rotate(-24 52 126)" />
        <ellipse cx="148" cy="126" rx="26" ry="15" fill="#f1ecff" stroke="#d5c9f5" stroke-width="2" transform="rotate(24 148 126)" />
      </g>
      <g v-else-if="accessories.back === 'leaf-cape'">
        <path d="M60 134 Q36 154 58 170 Q78 158 78 138 Z" fill="#94c9a2" stroke="#6da57d" stroke-width="2" />
        <path d="M140 134 Q164 154 142 170 Q122 158 122 138 Z" fill="#94c9a2" stroke="#6da57d" stroke-width="2" />
      </g>

      <!-- Growth tuft for grown stages -->
      <g v-if="stage === 'grown' || stage === 'radiant'">
        <path d="M100 74 Q96 58 106 50 Q108 64 100 74 Z" fill="#8fc29c" />
        <circle v-if="stage === 'radiant'" cx="128" cy="62" r="3.4" fill="#ffd76a" />
        <circle v-if="stage === 'radiant'" cx="68" cy="70" r="2.6" fill="#ffd76a" />
      </g>

      <!-- Species body -->
      <template v-if="species === 'mochi'">
        <rect x="52" y="72" width="96" height="94" rx="46" :fill="bodyColor" />
        <ellipse cx="100" cy="132" rx="32" ry="28" :fill="bellyColor" />
        <ellipse cx="54" cy="132" rx="11" ry="9" :fill="accentColor" opacity="0.7" />
        <ellipse cx="146" cy="132" rx="11" ry="9" :fill="accentColor" opacity="0.7" />
        <ellipse cx="100" cy="94" rx="30" ry="11" :fill="accentColor" opacity="0.28" />
      </template>
      <template v-else-if="species === 'pip'">
        <ellipse cx="100" cy="120" rx="44" ry="46" :fill="bodyColor" />
        <ellipse cx="100" cy="132" rx="28" ry="29" :fill="bellyColor" />
        <path d="M56 126 Q38 140 58 154 Q70 142 68 128 Z" :fill="accentColor" opacity="0.85" />
        <path d="M144 126 Q162 140 142 154 Q130 142 132 128 Z" :fill="accentColor" opacity="0.85" />
        <polygon points="100,120 86,130 100,136 114,130" fill="#f0a45b" />
        <path d="M88 76 Q92 58 100 52 Q98 64 104 72 Q108 60 116 56 Q110 70 112 78 Z" :fill="accentColor" />
      </template>
      <template v-else>
        <ellipse cx="100" cy="118" rx="47" ry="47" :fill="bodyColor" />
        <ellipse cx="100" cy="130" rx="29" ry="29" :fill="bellyColor" />
        <!-- Sprout leaves -->
        <path d="M100 74 Q99 62 98 56" fill="none" :stroke="accentColor" stroke-width="4" stroke-linecap="round" />
        <path d="M99 62 Q82 50 70 60 Q84 72 99 64 Z" :fill="accentColor" />
        <path d="M101 60 Q118 44 130 56 Q116 70 101 62 Z" :fill="accentColor" opacity="0.9" />
        <ellipse cx="64" cy="136" rx="10" ry="8" :fill="accentColor" opacity="0.55" />
        <ellipse cx="136" cy="136" rx="10" ry="8" :fill="accentColor" opacity="0.55" />
      </template>

      <!-- Cheeks -->
      <ellipse cx="68" cy="128" rx="8" ry="5" :fill="cheekColor" opacity="0.85" />
      <ellipse cx="132" cy="128" rx="8" ry="5" :fill="cheekColor" opacity="0.85" />

      <!-- Face -->
      <g v-if="accessories.face === 'star-eyes'">
        <polygon :points="starPoints(82, 112, 8)" fill="#f5b83d" stroke="#d69a26" stroke-width="1.2" />
        <polygon :points="starPoints(118, 112, 8)" fill="#f5b83d" stroke="#d69a26" stroke-width="1.2" />
      </g>
      <g v-else-if="mood === 'relaxed' || mood === 'resting'">
        <path d="M73 112 Q82 120 91 112" fill="none" stroke="#4a3b36" stroke-width="3.4" stroke-linecap="round" />
        <path d="M109 112 Q118 120 127 112" fill="none" stroke="#4a3b36" stroke-width="3.4" stroke-linecap="round" />
      </g>
      <g v-else-if="mood === 'excited'">
        <circle cx="82" cy="111" r="8" fill="#3f322d" />
        <circle cx="118" cy="111" r="8" fill="#3f322d" />
        <circle cx="79" cy="108" r="2.6" fill="#ffffff" />
        <circle cx="115" cy="108" r="2.6" fill="#ffffff" />
      </g>
      <g v-else-if="mood === 'curious'">
        <circle cx="82" cy="112" r="7" fill="#3f322d" />
        <circle cx="118" cy="110" r="5" fill="#3f322d" />
        <circle cx="80" cy="109" r="2.2" fill="#ffffff" />
      </g>
      <g v-else>
        <circle cx="82" cy="112" r="6" fill="#3f322d" />
        <circle cx="118" cy="112" r="6" fill="#3f322d" />
        <circle cx="80" cy="110" r="2" fill="#ffffff" />
        <circle cx="116" cy="110" r="2" fill="#ffffff" />
      </g>

      <!-- Mouth -->
      <ellipse v-if="mood === 'excited'" cx="100" cy="131" rx="7.5" ry="6.5" fill="#7a4b46" />
      <circle v-else-if="mood === 'curious'" cx="100" cy="130" r="3.6" fill="#7a4b46" />
      <path
        v-else-if="mood === 'encouraging'"
        d="M88 127 Q100 141 112 127 Z"
        fill="#7a4b46"
      />
      <path
        v-else
        d="M90 128 Q100 136 110 128"
        fill="none"
        stroke="#5c463f"
        stroke-width="3"
        stroke-linecap="round"
      />

      <!-- Glasses -->
      <g v-if="accessories.face === 'glasses'" fill="none" stroke="#4a3b3b" stroke-width="2.6">
        <circle cx="82" cy="112" r="13" />
        <circle cx="118" cy="112" r="13" />
        <path d="M95 112 L105 112" />
        <path d="M69 110 L58 106" />
        <path d="M131 110 L142 106" />
      </g>

      <!-- Neck accessory -->
      <g v-if="accessories.neck === 'scarf'">
        <rect x="68" y="143" width="64" height="14" rx="7" fill="#e8887a" />
        <rect x="118" y="150" width="12" height="24" rx="6" fill="#d9786b" />
      </g>
      <g v-else-if="accessories.neck === 'bell'">
        <path d="M72 148 Q100 158 128 148" fill="none" stroke="#c99a52" stroke-width="4" />
        <circle cx="100" cy="155" r="7.5" fill="#f4c64f" stroke="#d3a233" stroke-width="1.5" />
        <circle cx="100" cy="158" r="1.6" fill="#a97822" />
      </g>

      <!-- Hat accessory -->
      <g v-if="accessories.hat === 'beret'">
        <ellipse cx="102" cy="60" rx="36" ry="14" fill="#c96a7f" />
        <ellipse cx="96" cy="53" rx="22" ry="10" fill="#d97f92" />
        <circle cx="112" cy="46" r="4" fill="#c96a7f" />
      </g>
      <g v-else-if="accessories.hat === 'crown'">
        <polygon points="74,64 78,32 88,48 100,24 112,48 122,32 126,64" fill="#f4c64f" stroke="#d3a233" stroke-width="2" stroke-linejoin="round" />
        <circle cx="100" cy="52" r="4" fill="#ef7f8f" />
        <circle cx="85" cy="56" r="2.6" fill="#7fb3e0" />
        <circle cx="115" cy="56" r="2.6" fill="#7fb3e0" />
      </g>
      <g v-else-if="accessories.hat === 'leafcap'">
        <path d="M72 64 Q100 34 130 58 Q112 74 72 64 Z" fill="#8dbf8f" stroke="#6b9f70" stroke-width="2" />
        <path d="M100 58 Q104 46 116 42" fill="none" stroke="#6b9f70" stroke-width="2" stroke-linecap="round" />
        <circle cx="74" cy="64" r="4" fill="#6b9f70" />
      </g>
    </g>

    <!-- Sparkles for twinkle animation -->
    <g v-if="scene === 'night'" class="avatar-twinkle" fill="#fff3c4">
      <polygon :points="starPoints(36, 70, 4)" opacity="0.8" />
      <polygon :points="starPoints(166, 92, 3.4)" opacity="0.7" />
    </g>
  </svg>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  species: { type: String, default: 'sprout' },
  colors: { type: Object, default: null },
  mood: { type: String, default: 'happy' },
  stage: { type: String, default: 'baby' },
  accessories: { type: Object, default: () => ({}) },
  scene: { type: String, default: '' },
  animation: { type: String, default: '' },
  size: { type: [Number, String], default: 180 },
  label: { type: String, default: 'Virtual companion' }
})

const DEFAULT_COLORS = {
  sprout: { body: '#a9d8b4', accent: '#6fb087', belly: '#e7f5ea', cheek: '#ffc9c8' },
  mochi: { body: '#f8e9df', accent: '#d8a98e', belly: '#fff7f2', cheek: '#ffc9c8' },
  pip: { body: '#f7df8e', accent: '#e3a94c', belly: '#fff3cf', cheek: '#ffc0b5' }
}

const palette = computed(() => props.colors || DEFAULT_COLORS[props.species] || DEFAULT_COLORS.sprout)
const bodyColor = computed(() => palette.value.body)
const accentColor = computed(() => palette.value.accent || palette.value.body)
const bellyColor = computed(() => palette.value.belly || '#ffffff')
const cheekColor = computed(() => palette.value.cheek || '#ffc9c8')

const accessories = computed(() => props.accessories || {})
const scene = computed(() => props.scene || '')
const animationClass = computed(() => {
  if (props.animation === 'bounce') return 'avatar-bounce'
  if (props.animation === 'float') return 'avatar-float'
  if (props.animation === 'twinkle') return 'avatar-glow'
  return ''
})

const nightStars = [
  { id: 1, x: 34, y: 34, r: 2.4 },
  { id: 2, x: 62, y: 54, r: 1.8 },
  { id: 3, x: 104, y: 30, r: 2 },
  { id: 4, x: 176, y: 62, r: 2.2 },
  { id: 5, x: 28, y: 92, r: 1.6 },
  { id: 6, x: 170, y: 112, r: 1.5 }
]

function starPoints(cx, cy, outer) {
  const inner = outer * 0.45
  const points = []
  for (let index = 0; index < 10; index += 1) {
    const radius = index % 2 === 0 ? outer : inner
    const angle = (Math.PI / 5) * index - Math.PI / 2
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`)
  }
  return points.join(' ')
}
</script>

<style scoped>
.companion-avatar {
  display: block;
  overflow: visible;
  max-width: 100%;
  height: auto;
}

.avatar-bounce {
  animation: avatar-bounce 2.4s ease-in-out infinite;
  transform-origin: 100px 170px;
}

.avatar-float {
  animation: avatar-float 3.4s ease-in-out infinite;
}

.avatar-glow {
  animation: avatar-glow 2.8s ease-in-out infinite;
  transform-origin: 100px 120px;
}

.avatar-twinkle {
  animation: avatar-twinkle 2.2s ease-in-out infinite;
}

@keyframes avatar-bounce {
  0%, 100% { transform: translateY(0) scaleY(1); }
  45% { transform: translateY(-6px) scaleY(1.02); }
  60% { transform: translateY(0) scaleY(0.98); }
}

@keyframes avatar-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-7px); }
}

@keyframes avatar-glow {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.9; }
}

@keyframes avatar-twinkle {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .avatar-bounce,
  .avatar-float,
  .avatar-glow,
  .avatar-twinkle {
    animation: none;
  }
}
</style>
