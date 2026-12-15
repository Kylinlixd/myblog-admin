import { defineStore } from 'pinia'

import {
  changePassword as changePasswordRequest,
  getUserInfo as getUserInfoRequest,
  login as loginRequest,
  logout as logoutRequest,
  register as registerRequest,
  updateUserProfile,
  verifyTwoFactor as verifyTwoFactorRequest
} from '@/api/auth'
import {
  clearSession,
  getAccessToken,
  getRefreshToken
} from '@/services/http/tokenStorage'

const USER_KEY = 'blog.user'

function readUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY))
  } catch {
    return null
  }
}

export const useUserStore = defineStore('user', {
  state: () => ({
    userInfo: readUser(),
    accessToken: getAccessToken(),
    refreshToken: getRefreshToken(),
    initialized: false,
    twoFactorToken: ''
  }),

  getters: {
    token: (state) => state.accessToken,
    isLoggedIn: (state) => Boolean(state.accessToken),
    username: (state) => state.userInfo?.username,
    avatar: (state) => state.userInfo?.avatar,
    nickname: (state) => state.userInfo?.nickname || state.userInfo?.username
  },

  actions: {
    syncSession() {
      this.accessToken = getAccessToken()
      this.refreshToken = getRefreshToken()
    },

    async initialize() {
      if (this.initialized) return this.userInfo
      this.syncSession()
      if (this.accessToken && !window.location.pathname.startsWith('/blog')) {
        try {
          await this.getUserInfo()
        } catch (error) {
          if (error?.status === 401) this.clearUserData()
        }
      }
      this.initialized = true
      return this.userInfo
    },

    async login(username, password, captcha = {}) {
      this.clearUserData()
      try {
        const response = await loginRequest({
          username,
          password,
          captcha_id: captcha?.captchaId ?? captcha?.captcha_id,
          captcha_x: captcha?.captchaX ?? captcha?.captcha_x
        })
        const payload = response?.data || response || {}
        if (payload.require_2fa) {
          this.twoFactorToken = payload.two_factor_token || ''
          return {
            require2fa: true,
            token: this.twoFactorToken,
            expiresIn: payload.expires_in || 0
          }
        }
        this.twoFactorToken = ''
        this.syncSession()
        await this.getUserInfo()
        this.initialized = true
        return true
      } catch (error) {
        this.clearUserData()
        // 400/401 属于凭证错误，由登录页展示「用户名或密码错误」；
        // 验证码失效（428）、限流（429）、网络与 5xx 等继续向上抛，避免误报
        if (error?.status === 400 || error?.status === 401) return false
        throw error
      }
    },

    async verifyTwoFactor(code) {
      if (!this.twoFactorToken) return false
      try {
        await verifyTwoFactorRequest({ token: this.twoFactorToken, code })
        this.twoFactorToken = ''
        this.syncSession()
        await this.getUserInfo()
        this.initialized = true
        return true
      } catch (error) {
        // 验证码错误返回 400，保留挑战令牌让用户可以重试；
        // 挑战已过期/作废（data.expired）时清理令牌并交给页面返回登录表单
        if (error?.status === 400) {
          if (error?.fieldErrors?.expired) {
            this.twoFactorToken = ''
            throw error
          }
          return false
        }
        throw error
      }
    },

    cancelTwoFactor() {
      this.twoFactorToken = ''
    },

    async register(userData) {
      try {
        await registerRequest(userData)
        this.syncSession()
        await this.getUserInfo()
        this.initialized = true
        return true
      } catch (error) {
        this.clearUserData()
        throw error
      }
    },

    async getUserInfo() {
      const response = await getUserInfoRequest()
      this.userInfo = response?.data || response
      localStorage.setItem(USER_KEY, JSON.stringify(this.userInfo))
      return this.userInfo
    },

    async logout() {
      try {
        await logoutRequest()
      } finally {
        this.clearUserData()
      }
    },

    clearUserData() {
      clearSession()
      localStorage.removeItem(USER_KEY)
      this.userInfo = null
      this.accessToken = ''
      this.refreshToken = ''
      this.twoFactorToken = ''
      this.initialized = false
    },

    async changePassword(oldPassword, newPassword) {
      await changePasswordRequest({ oldPassword, newPassword })
      return true
    },

    async updateProfile(profileData) {
      const response = await updateUserProfile(profileData)
      const updated = response?.data || response
      this.userInfo = { ...this.userInfo, ...updated }
      localStorage.setItem(USER_KEY, JSON.stringify(this.userInfo))
      return this.userInfo
    },

    syncAvatar(avatar) {
      this.userInfo = { ...this.userInfo, avatar }
      localStorage.setItem(USER_KEY, JSON.stringify(this.userInfo))
    }
  }
})
