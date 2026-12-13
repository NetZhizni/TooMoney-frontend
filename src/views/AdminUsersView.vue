<script setup lang="ts">
  import { onMounted, ref } from 'vue'
  import { useAdminStore } from '../stores/admin'
  import { useAuthStore } from '../stores/auth'
  import { t } from '../i18n'

  const admin = useAdminStore()
  const authStore = useAuthStore()

  onMounted(() => admin.load())

  const newEmail = ref('')
  const adding = ref(false)

  async function handleAdd() {
    const email = newEmail.value.trim()
    if (!email) return
    adding.value = true
    try {
      await admin.addUser(email)
      newEmail.value = ''
    } catch {
      // admin.error already holds the message, shown below
    } finally {
      adding.value = false
    }
  }

  async function toggleActive(id: string, isActive: boolean) {
    if (id === authStore.uid && !isActive) {
      if (!confirm(t('admin.disableSelfConfirm'))) return
    }
    await admin.setActive(id, !isActive).catch(() => {})
  }

  async function toggleRole(id: string, role: 'owner' | 'member') {
    const next = role === 'owner' ? 'member' : 'owner'
    await admin.setRole(id, next).catch(() => {})
  }
</script>

<template>
  <div class="view">
    <div>
      <h1 class="page-title">{{ t('admin.title') }}</h1>
    </div>
    <div class="view-scroll">
      <div class="view-scroll-content">
        <p class="page-intro">{{ t('admin.hint') }}</p>

        <div class="add-row">
          <input
            v-model="newEmail"
            class="input"
            type="email"
            :placeholder="t('admin.emailPlaceholder')"
            :aria-label="t('admin.emailPlaceholder')"
            @keyup.enter="handleAdd"
          />
          <button
            class="btn btn-primary"
            :disabled="adding"
            @click="handleAdd"
          >
            {{ t('common.add') }}
          </button>
        </div>
        <p
          v-if="admin.error"
          class="field-error"
        >
          {{ admin.error }}
        </p>

        <ul
          v-if="admin.users.length"
          class="user-list"
        >
          <li
            v-for="u in admin.users"
            :key="u.id"
            class="user-row"
            :class="{ inactive: !u.isActive }"
          >
            <img
              v-if="u.photoUrl"
              :src="u.photoUrl"
              class="avatar"
              alt=""
            />
            <div
              v-else
              class="avatar avatar-fallback"
              :style="{ background: u.color }"
            >
              {{ (u.displayName || u.email).slice(0, 1) }}
            </div>
            <div class="row-text">
              <span class="row-title">
                {{ u.displayName }}
                <span
                  v-if="u.id === authStore.uid"
                  class="you-badge"
                  >{{ t('admin.you') }}</span
                >
              </span>
              <span class="row-sub">{{ u.email }}</span>
            </div>
            <button
              class="chip role-chip"
              :class="{ owner: u.role === 'owner' }"
              @click="toggleRole(u.id, u.role)"
            >
              {{ u.role === 'owner' ? t('admin.owner') : t('admin.member') }}
            </button>
            <button
              class="chip role-chip"
              :class="{ active: u.isActive }"
              @click="toggleActive(u.id, u.isActive)"
            >
              {{ u.isActive ? t('admin.active') : t('admin.disabled') }}
            </button>
          </li>
        </ul>
        <p
          v-else-if="!admin.loading"
          class="empty"
        >
          {{ t('admin.empty') }}
        </p>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
  /* .page-title, .page-intro, .input, .field-error, .chip and the row text
     (.row-text / .row-title / .row-sub) are global — see DESIGN.md. */
  .add-row {
    display: flex;
    gap: 8px;
  }
  /* Sits on the page background, so one fill step up (DESIGN.md §2). */
  .add-row input {
    flex: 1;
    min-width: 0;
    background: var(--surface);
  }
  .field-error {
    margin: 0;
  }
  .user-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .user-row {
    display: flex;
    align-items: center;
    gap: 12px;
    background: var(--surface);
    border-radius: var(--radius-md);
    padding: 10px 12px;
    box-shadow: var(--shadow-sm);
  }
  .user-row.inactive {
    opacity: 0.55;
  }
  .avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    object-fit: cover;
    flex-shrink: 0;
  }
  .avatar-fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--on-accent);
    font-weight: 700;
    font-size: var(--fs-body);
    text-transform: uppercase;
  }
  .you-badge {
    font-size: var(--fs-micro);
    font-weight: 600;
    color: var(--accent);
    border: 1px solid var(--accent);
    border-radius: var(--radius-pill);
    padding: 2px 6px;
    margin-left: 6px;
  }
  .role-chip {
    font-weight: 600;
  }
  .role-chip.owner {
    border-color: transparent;
    background: var(--accent-soft);
    color: var(--accent);
  }
  .role-chip.active {
    border-color: transparent;
    background: color-mix(in srgb, var(--income) 14%, transparent);
    color: var(--income);
  }
</style>

