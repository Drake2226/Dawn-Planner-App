<template>
  <div class="chart-box" :style="{ height: `${height}px` }">
    <canvas ref="canvasRef" role="img" :aria-label="ariaLabel || 'Chart'"></canvas>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useQuasar } from 'quasar'
import Chart from 'chart.js/auto'

const props = defineProps({
  type: { type: String, default: 'bar' },
  data: { type: Object, required: true },
  options: { type: Object, default: () => ({}) },
  height: { type: Number, default: 180 },
  ariaLabel: { type: String, default: 'Chart' }
})

const canvasRef = ref(null)
const $q = useQuasar()
let chart = null

function cssVar(name, fallback) {
  if (typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.body).getPropertyValue(name).trim()
  return value || fallback
}

function buildOptions() {
  const textSoft = cssVar('--text-soft', '#88818a')
  const text = cssVar('--text', '#45434a')
  const grid = cssVar('--border-soft', 'rgba(169, 120, 98, 0.13)')
  const surface = cssVar('--surface-strong', '#ffffff')
  const font = { family: "'Nunito Variable', Nunito, sans-serif" }
  const isCircular = props.type === 'doughnut' || props.type === 'pie'
  const showLegend = isCircular || props.type === 'line'

  const base = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 500, easing: 'easeOutQuart' },
    font,
    plugins: {
      legend: {
        display: showLegend,
        position: 'bottom',
        labels: {
          color: textSoft,
          usePointStyle: true,
          pointStyle: 'circle',
          boxWidth: 8,
          boxHeight: 8,
          padding: 14,
          font: { ...font, size: 11, weight: '700' }
        }
      },
      tooltip: {
        backgroundColor: surface,
        titleColor: text,
        bodyColor: textSoft,
        borderColor: grid,
        borderWidth: 1,
        padding: 11,
        cornerRadius: 12,
        displayColors: true,
        boxPadding: 4,
        titleFont: { ...font, weight: '800', size: 12 },
        bodyFont: { ...font, weight: '600', size: 12 }
      }
    }
  }

  if (isCircular) {
    base.cutout = '68%'
  } else {
    base.scales = {
      x: {
        grid: { display: false, drawBorder: false },
        border: { display: false },
        ticks: { color: textSoft, font: { ...font, size: 10, weight: '700' }, maxRotation: 0, autoSkip: true }
      },
      y: {
        beginAtZero: true,
        grid: { color: grid, drawBorder: false },
        border: { display: false },
        ticks: { color: textSoft, font: { ...font, size: 10, weight: '700' }, precision: 0, maxTicksLimit: 5 }
      }
    }
  }

  const user = props.options || {}
  const userPlugins = user.plugins || {}
  return {
    ...base,
    ...user,
    plugins: {
      ...base.plugins,
      ...userPlugins,
      legend: { ...base.plugins.legend, ...(userPlugins.legend || {}) },
      tooltip: { ...base.plugins.tooltip, ...(userPlugins.tooltip || {}) }
    },
    ...(base.scales ? { scales: { ...base.scales, ...(user.scales || {}) } } : {})
  }
}

function createChart() {
  if (!canvasRef.value) return
  chart = new Chart(canvasRef.value, {
    type: props.type,
    data: props.data,
    options: buildOptions()
  })
}

function destroyChart() {
  if (chart) {
    chart.destroy()
    chart = null
  }
}

function updateChart() {
  if (!chart) return
  chart.data = props.data
  chart.options = buildOptions()
  chart.update()
}

onMounted(async () => {
  await nextTick()
  createChart()
})

watch(() => props.data, updateChart, { deep: true })
watch(() => props.options, updateChart, { deep: true })
watch(() => props.type, async () => {
  destroyChart()
  await nextTick()
  createChart()
})
watch(() => $q.dark.isActive, async () => {
  destroyChart()
  await nextTick()
  createChart()
})
onBeforeUnmount(destroyChart)
</script>
