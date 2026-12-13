<script setup lang="ts">
import { ref } from 'vue'
import { LeftoverOutboxError, useServerStore } from '../stores/server'
import { usePopupsStore } from '../stores/popups'
import { getPersistedServerUrl } from '../config/serverConfig'
import { pendingRecordsLabel } from '../composables/useChangeServer'
import MdiIcon from '../components/common/MdiIcon.vue'
import { t, type MessageKey } from '../i18n'

const emit = defineEmits<{ back: [] }>()

const server = useServerStore()
const popups = usePopupsStore()
// The server this device used before, if it ended up here from it (see
// stores/server.ts's init()): connecting to it again keeps its data.
const url = ref(getPersistedServerUrl() ?? '')

/**
 * Changes this device queued for its previous server that the step just
 * taken would erase (see LeftoverOutboxError): says how many and where they
 * were going, and goes ahead only if the user accepts losing them.
 */
function confirmDiscard(cause: LeftoverOutboxError, proceed: () => Promise<void>) {
  const params = { count: cause.count, label: pendingRecordsLabel(cause.count), url: cause.previousUrl ?? '' }
  popups.confirmDialog({
    title: t('server.pendingOutboxTitle'),
    message: cause.previousUrl ? t('server.leftoverOutbox', params) : t('server.leftoverOutboxNoUrl', params),
    confirmLabel: t('server.pendingOutboxButton'),
    danger: true,
    onConfirm: async () => {
      await proceed()
      popups.closeConfirm()
    },
  })
}

async function handleConnect() {
  if (!url.value.trim() || server.connecting) return
  const target = url.value
  try {
    await server.connect(target)
    // connect() reloads the page on success — nothing left to do here.
  } catch (cause) {
    // Anything else: server.connectError already holds a message key for the template.
    if (cause instanceof LeftoverOutboxError) confirmDiscard(cause, () => server.connect(target, { force: true }))
  }
}

async function handleGoLocal() {
  try {
    await server.goLocalFirstTime()
  } catch (cause) {
    if (cause instanceof LeftoverOutboxError) confirmDiscard(cause, () => server.goLocalFirstTime({ force: true }))
    else console.error('[server] switching to local mode failed', cause)
  }
}
</script>

<template>
  <div class="auth-shell">
    <div class="auth-card">
      <button type="button" class="auth-back" @click="emit('back')">
        <MdiIcon name="mdiArrowLeft" :size="16" />
        {{ t('baseCurrencyOnboarding.backButton') }}
      </button>

      <MdiIcon name="mdiWalletOutline" :size="48" color="var(--accent)" />
      <h1>{{ t('server.setup.title') }}</h1>
      <p class="auth-lead">{{ t('server.setup.hint') }}</p>

      <form class="url-form" @submit.prevent="handleConnect">
        <label class="auth-label" for="server-url">{{ t('server.setup.urlLabel') }}</label>
        <input
          id="server-url"
          v-model="url"
          type="text"
          inputmode="url"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          :placeholder="t('server.setup.urlPlaceholder')"
          :disabled="server.connecting"
          class="input"
        />
        <button type="submit" class="btn btn-primary btn-block" :disabled="server.connecting || !url.trim()">
          {{ server.connecting ? t('server.setup.connecting') : t('server.setup.connectButton') }}
        </button>
        <p v-if="server.connectError" class="field-error" role="alert">{{ t(server.connectError as MessageKey) }}</p>
      </form>

      <div class="auth-divider"><span>{{ t('server.setup.orDivider') }}</span></div>

      <button type="button" class="btn btn-secondary btn-block" :disabled="server.connecting" @click="handleGoLocal">
        {{ t('server.setup.localButton') }}
      </button>
      <p class="hint">{{ t('server.setup.localHint') }}</p>
    </div>
  </div>
</template>

<style lang="scss" scoped>
/* Layout comes from the shared setup-flow primitives (.auth-*, styles/_auth.scss). */
.url-form {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 6px;
}
</style>

