<template>
  <main class="login-page">
    <section class="login-intro" :aria-label="t('login.ariaIntro')">
      <router-link class="login-brand" to="/blog"><span class="brand-mark"><img src="/logo-coffee-code-white.svg" alt="" aria-hidden="true" /></span><strong>{{ t('common.siteName') }}</strong></router-link>
      <div>
        <span class="login-kicker">CONTENT WORKSPACE</span>
        <h1>{{ t('login.heroTitle1') }}<br />{{ t('login.heroTitle2') }}</h1>
        <p>{{ t('login.heroDesc') }}</p>
      </div>
      <small>© {{ year }} {{ t('common.siteName') }} · Personal Blog</small>
    </section>

    <section class="login-panel">
      <div class="login-card">
        <header>
          <span class="login-kicker">WELCOME BACK</span>
          <h2>{{ twoFactorToken ? t('login.twoFactorTitle') : t('login.title') }}</h2>
          <p>{{ twoFactorToken ? t('login.twoFactorHint') : t('login.subtitle') }}</p>
        </header>

        <a-alert v-if="loginError" :message="loginError" type="error" show-icon class="login-alert" />

        <div v-if="twoFactorToken" class="login-twofactor">
          <a-form :model="twoFactorForm" layout="vertical" @finish="handleVerifyTwoFactor">
            <a-form-item :label="t('login.twoFactorCode')" name="code" :rules="[{ required: true, message: t('login.twoFactorCodeRequired') }]">
              <a-input
                v-model:value="twoFactorForm.code"
                size="large"
                :maxlength="16"
                inputmode="numeric"
                autocomplete="one-time-code"
                :placeholder="t('login.twoFactorPlaceholder')"
              >
                <template #prefix><SafetyOutlined /></template>
              </a-input>
            </a-form-item>
            <a-button type="primary" html-type="submit" size="large" block :loading="verifying">{{ t('login.twoFactorSubmit') }}</a-button>
          </a-form>
          <button type="button" class="login-twofactor__back" @click="cancelTwoFactor">{{ t('login.twoFactorBack') }}</button>
        </div>

        <a-form v-else :model="form" layout="vertical" @finish="handleLogin">
          <a-form-item :label="t('login.username')" name="username" :rules="[{ required: true, message: t('login.usernameRequired') }]">
            <a-input v-model:value="form.username" size="large" autocomplete="username" :placeholder="t('login.usernameRequired')">
              <template #prefix><user-outlined /></template>
            </a-input>
          </a-form-item>
          <a-form-item :label="t('login.password')" name="password" :rules="[{ required: true, message: t('login.passwordRequired') }]">
            <a-input-password v-model:value="form.password" size="large" autocomplete="current-password" :placeholder="t('login.passwordRequired')">
              <template #prefix><lock-outlined /></template>
            </a-input-password>
          </a-form-item>
          <div class="login-captcha">
            <SliderCaptcha ref="captchaRef" @verified="handleCaptchaVerified" @reset="handleCaptchaReset" />
          </div>
          <a-button type="primary" html-type="submit" size="large" block :loading="loading">{{ t('login.submit') }}</a-button>
        </a-form>

        <footer><span>{{ t('login.adminOnly') }}</span><router-link to="/blog">{{ t('login.backToBlog') }}</router-link></footer>
      </div>
    </section>
  </main>
</template>

<script setup>
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LockOutlined, SafetyOutlined, UserOutlined } from '@ant-design/icons-vue'

import SliderCaptcha from '@/components/common/SliderCaptcha.vue'
import { useUserStore } from '@/stores/user'
import { t } from '@/i18n'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const form = reactive({ username: '', password: '' })
const twoFactorForm = reactive({ code: '' })
const loading = ref(false)
const verifying = ref(false)
const loginError = ref('')
const year = new Date().getFullYear()
const captchaRef = ref(null)
const captchaProof = ref(null)
const twoFactorToken = ref('')

function handleCaptchaVerified(proof) {
  captchaProof.value = proof || null
}

function handleCaptchaReset() {
  captchaProof.value = null
}

function resetCaptcha() {
  captchaProof.value = null
  captchaRef.value?.reset?.()
}

async function navigateAfterLogin() {
  const requested = typeof route.query.redirect === 'string' ? route.query.redirect : ''
  const safeRedirect = requested.startsWith('/') && !requested.startsWith('//')
  await router.replace(safeRedirect ? requested : '/dashboard')
}

async function handleLogin() {
  if (!captchaProof.value) {
    loginError.value = t('login.captchaRequired')
    return
  }
  loading.value = true
  loginError.value = ''
  try {
    const result = await userStore.login(form.username, form.password, captchaProof.value)
    if (result && typeof result === 'object' && result.require2fa) {
      twoFactorToken.value = result.token || userStore.twoFactorToken || ''
      twoFactorForm.code = ''
      captchaProof.value = null
      return
    }
    if (!result) {
      loginError.value = t('login.invalidCredentials')
      resetCaptcha()
      return
    }
    twoFactorToken.value = ''
    await navigateAfterLogin()
  } catch (error) {
    loginError.value = error?.message || t('login.failedRetry')
    // 验证码一次有效：无论失败原因是什么（包括限流 429），都换一张新题
    resetCaptcha()
  } finally {
    loading.value = false
  }
}

async function handleVerifyTwoFactor() {
  const code = twoFactorForm.code.trim()
  if (!code) {
    loginError.value = t('login.twoFactorCodeRequired')
    return
  }
  verifying.value = true
  loginError.value = ''
  try {
    const success = await userStore.verifyTwoFactor(code)
    if (!success) {
      loginError.value = t('login.twoFactorInvalid')
      return
    }
    twoFactorToken.value = ''
    twoFactorForm.code = ''
    await navigateAfterLogin()
  } catch (error) {
    loginError.value = error?.message || t('login.twoFactorInvalid')
    if (error?.fieldErrors?.expired) {
      twoFactorToken.value = ''
      twoFactorForm.code = ''
      captchaProof.value = null
    }
  } finally {
    verifying.value = false
  }
}

function cancelTwoFactor() {
  twoFactorToken.value = ''
  twoFactorForm.code = ''
  loginError.value = ''
  userStore.cancelTwoFactor?.()
  captchaProof.value = null
}
</script>

<style scoped lang="scss">
.login-page { display: grid; min-height: 100vh; grid-template-columns: minmax(420px, .9fr) minmax(480px, 1.1fr); background: var(--color-page); }
.login-intro { position: relative; display: flex; overflow: hidden; padding: 46px 56px; flex-direction: column; justify-content: space-between; background: #10182b; color: white; }
.login-intro::before { position: absolute; width: 520px; height: 520px; border: 1px solid rgb(255 255 255 / 8%); border-radius: 50%; background: radial-gradient(circle, rgb(49 91 234 / 28%), transparent 68%); content: ''; right: -160px; top: 12%; }
.login-intro > * { position: relative; z-index: 1; }
.login-brand { display: flex; align-items: center; gap: 12px; color: white; font-size: 18px; }
.login-brand .brand-mark { display: grid; width: 44px; height: 44px; place-items: center; }
.login-brand .brand-mark img { display: block; width: 100%; height: 100%; object-fit: contain; }
.login-kicker { color: #7694ff; font-size: 10px; font-weight: 800; letter-spacing: .18em; }
.login-intro h1 { max-width: 640px; margin: 18px 0; font-size: clamp(38px, 5vw, 68px); line-height: 1.12; letter-spacing: -.045em; text-wrap: balance; }
.login-intro p { max-width: 560px; color: #aeb9ce; font-size: 17px; line-height: 1.8; }
.login-intro small { color: #8290ab; }
.login-panel { display: grid; padding: 32px; place-items: center; }
.login-card { width: min(100%, 430px); padding: 42px; border: 1px solid var(--color-border); border-radius: var(--radius-lg); background: white; box-shadow: var(--shadow-float); }
.login-card header { margin-bottom: 30px; }
.login-card h2 { margin: 8px 0 5px; color: var(--color-text); font-size: 30px; letter-spacing: -.03em; }
.login-card header p, .login-card footer { color: var(--color-text-secondary); }
.login-alert { margin-bottom: 20px; }
.login-card :deep(.ant-form-item-label > label) { color: var(--color-text); font-weight: 650; }
.login-card :deep(.ant-input-affix-wrapper) { border-radius: 10px; }
.login-card :deep(.ant-btn) { height: 46px; margin-top: 4px; border-radius: 10px; font-weight: 700; }
.login-captcha { margin: 2px 0 18px; }
.login-twofactor { display: grid; gap: 14px; }
.login-twofactor :deep(.ant-form-item) { margin-bottom: 16px; }
.login-twofactor__back { justify-self: start; border: 0; padding: 0; background: transparent; color: var(--color-primary); cursor: pointer; font: inherit; font-size: 12px; font-weight: 650; }
.login-twofactor__back:hover { text-decoration: underline; }
.login-card footer { display: flex; margin-top: 24px; gap: 6px; font-size: 12px; }
.login-card footer a:last-child { margin-left: auto; }
.login-card a { color: var(--color-primary); font-weight: 650; }
@media (max-width: 860px) { .login-page { grid-template-columns: 1fr; } .login-intro { min-height: 250px; padding: 30px; } .login-intro h1 { margin-block: 12px; font-size: 38px; } .login-intro p { margin: 0; font-size: 14px; } .login-intro small { display: none; } .login-panel { padding: 24px 16px; } }
@media (max-width: 480px) { .login-card { padding: 28px 22px; } .login-intro { min-height: 220px; padding: 24px 20px; } .login-intro h1 { font-size: 31px; } }
</style>
