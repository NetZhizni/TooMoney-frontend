<script setup lang="ts">
import { useToastsStore } from '../../stores/toasts'

// The shared notice with one action ("Undo", "Go to"), driven by
// stores/toasts.ts. Mounted once in App.vue's bottom .toast-stack, together
// with UpdateToast, so the two stack instead of covering each other.
const toasts = useToastsStore()
</script>

<template>
  <!-- The live region stays in the DOM, so a toast that appears is announced. -->
  <div class="action-toast-region" role="status" aria-live="polite">
    <Transition name="toast" mode="out-in">
      <div v-if="toasts.current" :key="toasts.current.id" class="toast action-toast">
        <span class="toast-text">{{ toasts.current.text }}</span>
        <div v-if="toasts.current.actionLabel" class="toast-actions">
          <button type="button" class="btn btn-primary" @click="toasts.act()">{{ toasts.current.actionLabel }}</button>
        </div>
        <!-- Runs out with the toast's own timeout, set inline. -->
        <span class="toast-timer" :style="{ animationDuration: `${toasts.current.timeoutMs}ms` }" aria-hidden="true" />
      </div>
    </Transition>
  </div>
</template>

<style lang="scss" scoped>
/* .toast-stack / .toast / .toast-text / .toast-actions are global (styles/_content.scss). */
.action-toast {
  overflow: hidden;
}

.toast-actions .btn {
  padding: 8px 14px;
  white-space: nowrap;
}

.toast-timer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: var(--accent);
  transform-origin: left center;
  animation: toast-timer linear forwards;
}

@keyframes toast-timer {
  from {
    transform: scaleX(1);
  }
  to {
    transform: scaleX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .toast-timer {
    display: none;
  }
}

.toast-enter-active {
  @include transition((transform, opacity), var(--dur-base), var(--ease-spring));
}
.toast-leave-active {
  @include transition((transform, opacity), var(--dur-fast), var(--ease-exit));
}
/* .toast. in front: beats the stack's `.toast-stack .toast { transform: none }`. */
.toast.toast-enter-from,
.toast.toast-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
</style>
