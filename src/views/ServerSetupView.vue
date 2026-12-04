<script setup lang="ts">
import { ref } from 'vue'
import { useServerStore } from '../stores/server'
import MdiIcon from '../components/common/MdiIcon.vue'
import { t, type MessageKey } from '../i18n'

const emit = defineEmits<{ back: [] }>()

const server = useServerStore()
const url = ref('')

async function handleConnect() {
  if (!url.value.trim() || server.connecting) return
  try {
    await server.connect(url.value)
    // connect() reloads the page on success — nothing left to do here.
  } catch {
    // server.connectError already holds a message key for the template.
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
        <p v-if="server.connectError" class="field-error">{{ t(server.connectError as MessageKey) }}</p>
      </form>

      <div class="auth-divider"><span>{{ t('server.setup.orDivider') }}</span></div>

      <button type="button" class="btn btn-secondary btn-block" :disabled="server.connecting" @click="server.goLocalFirstTime()">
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

