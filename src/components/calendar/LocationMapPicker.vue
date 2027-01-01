<template>
  <div class="map-wrap">
    <div ref="mapEl" class="map-el" role="application" aria-label="Interactive location map"></div>
    <p class="tiny map-hint">
      <MapPin :size="13" />
      <span>Tap the map to place the reminder location. Map tiles need internet access; manual coordinates work offline.</span>
    </p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { MapPin } from 'lucide-vue-next'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { MAP_ATTRIBUTION, MAP_TILE_URL } from 'src/services/LocationSearchService'

const props = defineProps({
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  radius: { type: Number, default: 150 },
  interactive: { type: Boolean, default: true }
})
const emit = defineEmits(['update:coordinates'])

const mapEl = ref(null)
let map = null
let marker = null
let circle = null

function hasCoords(lat, lng) {
  return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
    Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180 &&
    lat !== null && lng !== null && lat !== '' && lng !== ''
}

function setMarker(lat, lng, { pan = false } = {}) {
  if (!map) return
  const position = [Number(lat), Number(lng)]
  if (!marker) {
    marker = L.circleMarker(position, {
      radius: 8,
      color: '#a97862',
      weight: 3,
      fillColor: '#f1d9cb',
      fillOpacity: 0.95
    }).addTo(map)
    circle = L.circle(position, {
      radius: Math.max(20, Number(props.radius) || 150),
      color: '#a97862',
      weight: 1,
      fillColor: '#a97862',
      fillOpacity: 0.12
    }).addTo(map)
  } else {
    marker.setLatLng(position)
    circle.setLatLng(position)
    circle.setRadius(Math.max(20, Number(props.radius) || 150))
  }
  if (pan) map.setView(position, Math.max(map.getZoom(), 14))
}

onMounted(() => {
  if (!mapEl.value) return
  try {
    map = L.map(mapEl.value, {
      zoomControl: true,
      attributionControl: true,
      worldCopyJump: true
    }).setView([20, 0], 2)
    L.tileLayer(MAP_TILE_URL, { attribution: MAP_ATTRIBUTION, maxZoom: 19 }).addTo(map)
    if (hasCoords(props.latitude, props.longitude)) {
      setMarker(props.latitude, props.longitude, { pan: true })
    }
    if (props.interactive) {
      map.on('click', event => {
        const lat = Math.round(event.latlng.lat * 1000000) / 1000000
        const lng = Math.round(event.latlng.lng * 1000000) / 1000000
        setMarker(lat, lng)
        emit('update:coordinates', { latitude: lat, longitude: lng })
      })
    }
    setTimeout(() => {
      try {
        map?.invalidateSize()
      } catch {
        // Map may be hidden inside a closed sheet.
      }
    }, 150)
  } catch (error) {
    console.warn('[Dawn Planner] Map could not be initialised:', error)
  }
})

watch(
  () => [props.latitude, props.longitude, props.radius],
  ([lat, lng, radius]) => {
    if (!map) return
    if (hasCoords(lat, lng)) {
      setMarker(lat, lng, { pan: true })
    }
    if (circle && radius) circle.setRadius(Math.max(20, Number(radius) || 150))
  }
)

onBeforeUnmount(() => {
  if (map) {
    try {
      map.remove()
    } catch {
      // map already disposed
    }
  }
  map = null
  marker = null
  circle = null
})
</script>

<style scoped>
.map-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.map-el {
  width: 100%;
  height: 220px;
  border-radius: 18px;
  overflow: hidden;
  box-shadow: var(--clay-raised);
  background: var(--surface-muted);
  z-index: 0;
}

.map-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
}
</style>
