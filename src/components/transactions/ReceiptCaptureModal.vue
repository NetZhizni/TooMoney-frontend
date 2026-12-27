<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import Modal from '../common/Modal.vue'
import MdiIcon from '../common/MdiIcon.vue'
import { cameraSupported } from '../../utils/camera'
import { pastedImage, pickImageFile, readClipboardImage } from '../../utils/imageFile'
import { t } from '../../i18n'

/**
 * Фото чека для розпізнавання, коли для нього потрібне власне вікно (решту
 * робить меню "⋯", див. PageFab.vue): "наживо" через камеру пристрою
 * (getUserMedia, знімок кадром у canvas — без переходу у нативний застосунок
 * камери), або місце, куди вставити зображення, якщо буфер обміну не вдалося
 * прочитати самим. Готовий File іде в ReceiptEditModal.vue (scanFile), яке
 * шле його далі в POST /api/receipts/scan.
 */
const props = defineProps<{ open: boolean; source: 'camera' | 'clipboard'; nothingToPaste?: boolean }>()
const emit = defineEmits<{ close: []; picked: [File] }>()

const title = computed(() => t(props.source === 'camera' ? 'receipts.capture.cameraTitle' : 'receipts.capture.clipboardTitle'))

// ---------- Камера ----------

const videoEl = ref<HTMLVideoElement | null>(null)
const cameraError = ref('')
const facingMode = ref<'environment' | 'user'>('environment')
let stream: MediaStream | null = null
// Which start is the current one: the camera may be allowed only after the
// popup is closed or the other camera is asked for, and nobody would turn
// that stream off.
let run = 0

function stopCamera() {
  run++
  stream?.getTracks().forEach((track) => track.stop())
  stream = null
}

async function startCamera() {
  stopCamera()
  cameraError.value = ''
  if (!cameraSupported()) {
    cameraError.value = t('receipts.capture.cameraUnavailable')
    return
  }
  const mine = run
  try {
    const started = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facingMode.value } },
      audio: false,
    })
    if (mine !== run) {
      started.getTracks().forEach((track) => track.stop())
      return
    }
    stream = started
    await nextTick()
    if (videoEl.value) {
      videoEl.value.srcObject = stream
      await videoEl.value.play().catch(() => {})
    }
  } catch (error) {
    if (mine !== run) return
    console.error('[receipt-capture] camera failed', error)
    cameraError.value = t('receipts.capture.cameraFailed')
  }
}

async function flipCamera() {
  facingMode.value = facingMode.value === 'environment' ? 'user' : 'environment'
  await startCamera()
}

function shoot() {
  const video = videoEl.value
  if (!video || !video.videoWidth) return
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  canvas.toBlob(
    (blob) => {
      if (!blob) return
      stopCamera()
      emit('picked', new File([blob], 'receipt.jpg', { type: 'image/jpeg' }))
    },
    'image/jpeg',
    0.92,
  )
}

/** The gallery instead, as in a phone's own camera: also the way on when the camera can't be turned on. */
async function choosePhoto() {
  const file = await pickImageFile()
  if (!props.open) return
  if (file) emit('picked', file)
  // A phone may have taken the camera away while its gallery was in front.
  else if (stream && !stream.active) await startCamera()
}

// ---------- Буфер обміну ----------

const clipboardError = ref('')
const pasteTarget = ref<HTMLDivElement | null>(null)

function onPaste(e: ClipboardEvent) {
  e.preventDefault()
  const file = pastedImage(e.clipboardData)
  if (file) emit('picked', file)
  else clipboardError.value = t('receipts.capture.noImageInClipboard')
}

async function retryClipboard() {
  clipboardError.value = ''
  try {
    const file = await readClipboardImage()
    if (!props.open) return
    if (file) emit('picked', file)
    else clipboardError.value = t('receipts.capture.noImageInClipboard')
  } catch (error) {
    console.warn('[receipt-capture] the clipboard can\'t be read, only pasted into', error)
    pasteTarget.value?.focus()
  }
}

// ---------- Спільне ----------

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) {
      stopCamera()
      return
    }
    if (props.source === 'camera') {
      await startCamera()
      return
    }
    clipboardError.value = props.nothingToPaste ? t('receipts.capture.noImageInClipboard') : ''
    // After the sheet has put the focus on its own first button (see Modal.vue).
    await nextTick()
    await nextTick()
    pasteTarget.value?.focus()
  },
)

// Захист, якщо сторінку покинули (зміна маршруту) просто під час зйомки —
// без цього камера лишалась би увімкненою в фоні, поки браузер не прибере
// сам MediaStream (не завжди відбувається одразу).
onUnmounted(stopCamera)
</script>

<template>
  <Modal :open="open" :title="title" @close="emit('close')">
    <div v-if="source === 'camera'" class="camera-view">
      <div class="camera-frame">
        <video ref="videoEl" autoplay muted playsinline />
        <p v-if="cameraError" class="camera-error" role="alert">{{ cameraError }}</p>
      </div>
      <div class="camera-controls">
        <button type="button" class="ctrl-btn" :aria-label="t('receipts.capture.choosePhoto')" @click="choosePhoto">
          <MdiIcon name="mdiImageMultipleOutline" :size="20" />
        </button>
        <button type="button" class="shutter-btn" :disabled="!!cameraError" :aria-label="t('receipts.capture.shoot')" @click="shoot">
          <span class="shutter-inner" />
        </button>
        <button type="button" class="ctrl-btn" :aria-label="t('receipts.capture.flipCamera')" @click="flipCamera">
          <MdiIcon name="mdiCameraFlipOutline" :size="20" />
        </button>
      </div>
    </div>

    <div v-else class="clipboard-view">
      <div ref="pasteTarget" class="paste-target" tabindex="0" contenteditable="true" @paste="onPaste">
        <MdiIcon name="mdiContentPaste" :size="26" color="var(--text-muted)" />
        <span>{{ t('receipts.capture.pasteHint') }}</span>
      </div>

      <p v-if="clipboardError" class="clipboard-error" role="alert">{{ clipboardError }}</p>
      <button type="button" class="btn btn-secondary retry-btn" @click="retryClipboard">{{ t('receipts.capture.retryPaste') }}</button>
    </div>
  </Modal>
</template>

<style scoped>
.camera-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.camera-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  background: #000;
  border-radius: var(--radius-md);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.camera-frame video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.camera-error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  margin: 0;
  text-align: center;
  color: var(--on-accent);
  font-size: var(--fs-footnote);
  background: var(--scrim);
}

.camera-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
}

.ctrl-btn {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  border: none;
  background: var(--surface-2);
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.shutter-btn {
  width: 66px;
  height: 66px;
  border-radius: 50%;
  border: 3px solid var(--accent);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.shutter-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.shutter-inner {
  width: 50px;
  height: 50px;
  border-radius: 50%;
  background: var(--accent);
}

.shutter-btn:active .shutter-inner {
  transform: scale(0.9);
}

.clipboard-view {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.paste-target {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  padding: 28px 16px;
  border: 1.5px dashed var(--border);
  border-radius: var(--radius-md);
  color: var(--text-muted);
  font-size: var(--fs-footnote);
  cursor: text;
  outline: none;
}

.paste-target:focus {
  border-color: var(--accent);
}

.clipboard-error {
  margin: 0;
  font-size: var(--fs-caption);
  color: var(--expense);
  text-align: center;
}

.retry-btn {
  width: 100%;
}
</style>
