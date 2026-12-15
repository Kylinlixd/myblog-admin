import { createPinia, setActivePinia } from 'pinia'

import { useUserStore } from '../user'
import { getUserInfo as getUserInfoRequest, register as registerRequest } from '@/api/auth'

jest.mock('@/api/auth', () => ({
  changePassword: jest.fn(),
  getUserInfo: jest.fn(),
  login: jest.fn(),
  logout: jest.fn(),
  register: jest.fn(),
  updateUserProfile: jest.fn(),
  verifyTwoFactor: jest.fn()
}))

describe('user store session', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('initializes from the canonical access token', () => {
    localStorage.setItem('blog.accessToken', 'access-value')

    const store = useUserStore()

    expect(store.accessToken).toBe('access-value')
    expect(store.token).toBe('access-value')
    expect(store.isLoggedIn).toBe(true)
  })

  it('clears the canonical session', () => {
    localStorage.setItem('blog.accessToken', 'access-value')
    localStorage.setItem('blog.refreshToken', 'refresh-value')
    const store = useUserStore()

    store.clearUserData()

    expect(localStorage.getItem('blog.accessToken')).toBeNull()
    expect(localStorage.getItem('blog.refreshToken')).toBeNull()
  })

  it('keeps register backend errors available to the register page', async () => {
    registerRequest.mockRejectedValueOnce(new Error('邮箱已存在'))
    const store = useUserStore()

    await expect(store.register({ username: 'kylin' })).rejects.toThrow('邮箱已存在')
    expect(store.isLoggedIn).toBe(false)
  })

  it('reports credential failures (400/401) from login as a plain false', async () => {
    const loginRequest = require('@/api/auth').login
    loginRequest.mockRejectedValueOnce({ status: 400 })
    const store = useUserStore()

    await expect(store.login('kylin', 'wrong-password')).resolves.toBe(false)
    expect(store.isLoggedIn).toBe(false)
  })

  it('rethrows non-credential login failures so the page can show the real reason', async () => {
    const loginRequest = require('@/api/auth').login
    loginRequest.mockRejectedValueOnce(Object.assign(new Error('网络连接失败，请稍后重试'), { status: 0 }))
    const store = useUserStore()

    await expect(store.login('kylin', 'any-password')).rejects.toThrow('网络连接失败')
    expect(store.isLoggedIn).toBe(false)
  })

  it('passes the slider captcha proof and keeps the 2FA challenge pending', async () => {
    const loginRequest = require('@/api/auth').login
    loginRequest.mockResolvedValueOnce({
      code: 200,
      message: '需要两步验证',
      data: { require_2fa: true, two_factor_token: 'challenge-token', expires_in: 300 }
    })
    const store = useUserStore()

    await expect(store.login('kylin', 'secret', { captchaId: 'captcha-id', captchaX: 128 })).resolves.toEqual({
      require2fa: true,
      token: 'challenge-token',
      expiresIn: 300
    })

    expect(loginRequest).toHaveBeenCalledWith({
      username: 'kylin',
      password: 'secret',
      captcha_id: 'captcha-id',
      captcha_x: 128
    })
    expect(store.twoFactorToken).toBe('challenge-token')
    expect(store.isLoggedIn).toBe(false)
  })

  it('completes the session after a valid two-factor code', async () => {
    const { verifyTwoFactor, getUserInfo } = require('@/api/auth')
    verifyTwoFactor.mockImplementationOnce(async () => {
      localStorage.setItem('blog.accessToken', 'access-after-2fa')
      return { code: 200, data: { access: 'access-after-2fa' } }
    })
    getUserInfo.mockResolvedValueOnce({ code: 200, data: { username: 'kylin' } })
    const store = useUserStore()
    store.twoFactorToken = 'pending-token'

    await expect(store.verifyTwoFactor('123456')).resolves.toBe(true)

    expect(verifyTwoFactor).toHaveBeenCalledWith({ token: 'pending-token', code: '123456' })
    expect(store.twoFactorToken).toBe('')
    expect(store.isLoggedIn).toBe(true)
    expect(store.username).toBe('kylin')
  })

  it('keeps the pending challenge when the two-factor code is rejected', async () => {
    const { verifyTwoFactor } = require('@/api/auth')
    verifyTwoFactor.mockRejectedValueOnce({ status: 400 })
    const store = useUserStore()
    store.twoFactorToken = 'pending-token'

    await expect(store.verifyTwoFactor('000000')).resolves.toBe(false)
    expect(store.twoFactorToken).toBe('pending-token')
    expect(store.isLoggedIn).toBe(false)
  })

  it('keeps the cached session when initialization fails temporarily', async () => {
    localStorage.setItem('blog.accessToken', 'access-value')
    getUserInfoRequest.mockRejectedValueOnce({ status: 500 })
    const store = useUserStore()

    await store.initialize()

    expect(store.isLoggedIn).toBe(true)
    expect(localStorage.getItem('blog.accessToken')).toBe('access-value')
    expect(store.initialized).toBe(true)
  })

  it('clears the cached session when initialization confirms a 401', async () => {
    localStorage.setItem('blog.accessToken', 'access-value')
    localStorage.setItem('blog.refreshToken', 'refresh-value')
    getUserInfoRequest.mockRejectedValueOnce({ status: 401 })
    const store = useUserStore()

    await store.initialize()

    expect(store.isLoggedIn).toBe(false)
    expect(localStorage.getItem('blog.accessToken')).toBeNull()
  })
})
