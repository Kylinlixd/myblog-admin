<template>
  <div class="slider-captcha" :class="{ 'is-verified': verified, 'is-dragging': dragging }">
    <div v-if="loading" class="slider-captcha__placeholder">{{ t('login.captchaLoading') }}</div>
    <div v-else-if="loadError" class="slider-captcha__placeholder slider-captcha__placeholder--error" role="alert">
      <span>{{ t('login.captchaLoadFailed') }}</span>
      <button type="button" @click="load">{{ t('login.captchaRetry') }}</button>
    </div>
    <div v-else-if="verified" class="slider-captcha__verified" role="status">
      <span class="slider-captcha__verified-badge" aria-hidden="true"><CheckOutlined /></span>
      <span class="slider-captcha__verified-text">{{ t('login.captchaVerified') }}</span>
      <button type="button" class="slider-captcha__refresh" @click="load">{{ t('login.captchaRefresh') }}</button>
    </div>
    <template v-else-if="challenge">
      <div class="slider-captcha__stage" :style="{ aspectRatio: `${imageWidth} / ${imageHeight}` }">
        <img class="slider-captcha__bg" :src="challenge.bg_image" alt="" draggable="false" />
        <img class="slider-captcha__piece" :src="challenge.piece_image" alt="" draggable="false" :style="pieceStyle" />
      </div>
      <div class="slider-captcha__controls">
        <div ref="track" class="slider-captcha__track">
          <span class="slider-captcha__fill" :style="{ width: `calc(${handleX}px + 44px)` }" aria-hidden="true" />
          <span v-if="!hasMoved" class="slider-captcha__hint">{{ t('login.captchaPrompt') }}</span>
          <button
            ref="handle"
            type="button"
            class="slider-captcha__handle"
            :style="{ transform: `translateX(${handleX}px)` }"
            role="slider"
            :aria-valuemin="0"
            :aria-valuemax="maxOffset"
            :aria-valuenow="offset"
            :aria-label="t('login.captchaSliderAria')"
            @pointerdown="startDrag"
            @pointermove="onPointerMove"
            @pointerup="endDrag"
            @pointercancel="endDrag"
            @keydown="onKeydown"
          >
            <RightOutlined />
          </button>
        </div>
        <button type="button" class="slider-captcha__refresh" @click="load">
          {{ t('login.captchaRefresh') }}
        </button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { CheckOutlined, RightOutlined } from '@ant-design/icons-vue'

import { getLoginCaptcha } from '@/api/auth'
import { t } from '@/i18n'

const emit = defineEmits(['verified', 'reset'])

const challenge = ref(null)
const loading = ref(false)
const loadError = ref(false)
const verified = ref(false)
const dragging = ref(false)
const handleX = ref(0)
const range = ref(1)
const track = ref(null)
const handle = ref(null)

let startClientX = 0
let startHandleX = 0

const imageWidth = computed(() => Number(challenge.value?.image_width) || 320)
const imageHeight = computed(() => Number(challenge.value?.image_height) || 160)
const maxOffset = computed(() => Math.max(1, imageWidth.value - (Number(challenge.value?.piece_size) || 56)))
const offset = computed(() => Math.round((handleX.value / Math.max(1, range.value)) * maxOffset.value))
const hasMoved = computed(() => handleX.value > 0)

const pieceStyle = computed(() => {
  const data = challenge.value
  if (!data) return {}
  return {
    left: `${(offset.value / imageWidth.value) * 100}%`,
    top: `${(Number(data.piece_y) / imageHeight.value) * 100}%`,
    width: `${(Number(data.piece_size) / imageWidth.value) * 100}%`,
    height: `${(Number(data.piece_size) / imageHeight.value) * 100}%`
  }
})

function measureRange() {
  range.value = Math.max(1, (track.value?.clientWidth || 0) - (handle.value?.clientWidth || 44))
}

function completeDrag() {
  if (!challenge.value || verified.value) return
  if (offset.value <= 0) return
  verified.value = true
  emit('verified', {
    captchaId: challenge.value.captcha_id,
    captchaX: offset.value
  })
}

function startDrag(event) {
  if (verified.value || loading.value) return
  if (event.button !== undefined && event.button !== 0) return
  measureRange()
  dragging.value = true
  startClientX = event.clientX
  startHandleX = handleX.value
  event.currentTarget.setPointerCapture?.(event.pointerId)
  event.preventDefault()
}

function onPointerMove(event) {
  if (!dragging.value) return
  const delta = event.clientX - startClientX
  handleX.value = Math.min(range.value, Math.max(0, startHandleX + delta))
  event.preventDefault()
}

function endDrag(event) {
  if (!dragging.value) return
  dragging.value = false
  try {
    event.currentTarget.releasePointerCapture?.(event.pointerId)
  } catch (error) {
    /* 指针捕获已释放 */
  }
  completeDrag()
}

function onKeydown(event) {
  if (verified.value) return
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' ']
  if (!keys.includes(event.key)) return
  event.preventDefault()
  measureRange()
  if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
    handleX.value = Math.max(0, handleX.value - Math.max(1, range.value / 50))
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
    handleX.value = Math.min(range.value, handleX.value + Math.max(1, range.value / 50))
  } else if (event.key === 'Home') {
    handleX.value = 0
  } else {
    completeDrag()
  }
}

async function load() {
  if (loading.value) return
  loading.value = true
  loadError.value = false
  verified.value = false
  handleX.value = 0
  challenge.value = null
  // 用户主动换题或登录失败重置时，父组件必须丢弃旧的验证凭证
  emit('reset')
  try {
    const response = await getLoginCaptcha()
    const data = response?.data || response
    if (data && data.enabled === false) {
      emit('verified', { disabled: true })
      return
    }
    if (!data?.captcha_id || !data?.bg_image || !data?.piece_image) {
      throw new Error('invalid captcha payload')
    }
    challenge.value = data
  } catch (error) {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

onMounted(load)
defineExpose({ reset: load, reload: load })
</script>

<style scoped>
.slider-captcha { display: grid; gap: 10px; }
.slider-captcha__placeholder { display: flex; min-height: 160px; align-items: center; justify-content: center; gap: 10px; border: 1px dashed var(--color-border, #dfe4ee); border-radius: 12px; color: var(--color-text-secondary, #64748b); background: #f7f9fc; font-size: 13px; }
.slider-captcha__placeholder--error button { border: 0; padding: 0; color: var(--color-primary, #315bea); background: transparent; cursor: pointer; font: inherit; font-weight: 650; }
.slider-captcha__stage { position: relative; width: 100%; overflow: hidden; border-radius: 12px; background: #1b2438; aspect-ratio: 2 / 1; user-select: none; }
.slider-captcha__bg, .slider-captcha__piece { position: absolute; display: block; pointer-events: none; user-select: none; }
.slider-captcha__bg { inset: 0; width: 100%; height: 100%; object-fit: fill; }
.slider-captcha__piece { top: 0; left: 0; filter: drop-shadow(0 4px 8px rgb(0 0 0 / 28%)); }
.slider-captcha__controls { display: flex; align-items: center; gap: 12px; }
.slider-captcha__track { position: relative; display: flex; flex: 1; height: 44px; align-items: center; overflow: hidden; border: 1px solid #dfe4ee; border-radius: 999px; background: #f2f5fa; touch-action: none; }
.slider-captcha__fill { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 999px; background: linear-gradient(90deg, rgb(49 91 234 / 14%), rgb(49 91 234 / 28%)); transition: width .12s ease; }
.slider-captcha.is-dragging .slider-captcha__fill { transition: none; }
.slider-captcha__hint { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding-left: 48px; color: #7c8798; font-size: 12px; white-space: nowrap; pointer-events: none; }
.slider-captcha__handle { position: absolute; top: 0; left: 0; z-index: 1; display: grid; width: 44px; height: 44px; padding: 0; border: 1px solid rgb(49 91 234 / 24%); border-radius: 50%; background: #fff; box-shadow: 0 4px 12px rgb(49 91 234 / 20%); color: var(--color-primary, #315bea); cursor: grab; place-items: center; touch-action: none; transition: transform .12s ease; }
.slider-captcha.is-dragging .slider-captcha__handle { cursor: grabbing; transition: none; }
.slider-captcha__refresh { border: 0; padding: 4px 2px; color: var(--color-primary, #315bea); background: transparent; cursor: pointer; font: inherit; font-size: 12px; font-weight: 650; white-space: nowrap; }
.slider-captcha__verified { display: flex; min-height: 48px; align-items: center; gap: 10px; padding: 0 14px; border: 1px solid rgb(22 163 74 / 26%); border-radius: 12px; background: #f0fdf4; color: #15803d; font-size: 13px; font-weight: 650; }
.slider-captcha__verified-badge { display: grid; flex: 0 0 auto; width: 24px; height: 24px; border-radius: 50%; background: #16a34a; color: #fff; font-size: 13px; place-items: center; }
.slider-captcha__verified-text { flex: 1; }
.slider-captcha__verified .slider-captcha__refresh { color: #15803d; }
</style>
