<script setup lang="ts">
import { ref } from 'vue'
import { useServerStore } from '../stores/server'
import MdiIcon from '../components/common/MdiIcon.vue'
import { t } from '../i18n'

/**
 * Shown instead of ServerSetupView when this device was set up with a server
 * but can't reach it and has nothing cached to start from (see
 * stores/server.ts's init()). Its data, unsent changes included, stays put
 * until the server answers again.
 */
const server = useServerStore()
const retrying = ref(false)

async function retry() {
  if (retrying.value) return
  retrying.value = true
  try {
    await server.retryInit()
  } finally {
    retrying.value = false
  }
}
</script>

<template>
  <div class="auth-shell">
    <div class="auth-card" role="alert">
      <MdiIcon name="mdiCloudOffOutline" :size="48" color="var(--text-muted)" />
      <h1>{{ t('server.unreachable.title') }}</h1>
      <p class="auth-lead">{{ t('server.unreachable.message', { url: server.unreachableUrl ?? '' }) }}</p>
      <button type="button" class="btn btn-primary btn-block" :disabled="retrying" @click="retry">
        {{ t('common.retry') }}
      </button>
      <button type="button" class="btn btn-secondary btn-block" :disabled="retrying" @click="server.forgetUnreachable()">
        {{ t('server.unreachable.otherServer') }}
      </button>
    </div>
  </div>
</template>
