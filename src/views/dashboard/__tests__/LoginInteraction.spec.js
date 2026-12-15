import { flushPromises, mount } from '@vue/test-utils'
import fs from 'node:fs'
import path from 'node:path'

import Login from '@/views/Login.vue'

const mockLogin = jest.fn()
const mockVerifyTwoFactor = jest.fn()
const mockCancelTwoFactor = jest.fn()
const mockReplace = jest.fn()

jest.mock('@/stores/user', () => ({
  useUserStore: () => ({
    login: mockLogin,
    verifyTwoFactor: mockVerifyTwoFactor,
    cancelTwoFactor: mockCancelTwoFactor,
    twoFactorToken: ''
  })
}))

jest.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: mockReplace })
}))

const ButtonStub = {
  props: ['loading', 'disabled', 'htmlType'],
  template: '<button :type="htmlType === \'submit\' ? \'submit\' : \'button\'" :disabled="disabled || loading" v-bind="$attrs"><slot /></button>'
}

const SliderCaptchaStub = {
  name: 'SliderCaptcha',
  emits: ['verified'],
  template: '<div class="slider-captcha-stub"></div>',
  methods: { reset() {} }
}

const globalStubs = {
  'a-alert': { props: ['message'], template: '<div class="login-error">{{ message }}</div>' },
  'a-button': ButtonStub,
  'a-form': {
    emits: ['finish'],
    template: '<form @submit.prevent="$emit(\'finish\')"><slot /></form>'
  },
  'a-form-item': { template: '<div><slot /></div>' },
  'a-input': { props: ['size', 'autocomplete', 'placeholder', 'value'], template: '<input />' },
  'a-input-password': { props: ['size', 'autocomplete', 'placeholder', 'value'], template: '<input type="password" />' },
  'user-outlined': true,
  'lock-outlined': true,
  'safety-outlined': true,
  SliderCaptcha: SliderCaptchaStub,
  'router-link': { template: '<a><slot /></a>' }
}

async function emitCaptchaVerified(wrapper) {
  wrapper.findComponent({ name: 'SliderCaptcha' }).vm.$emit('verified', {
    captchaId: 'captcha-id',
    captchaX: 128
  })
  await wrapper.vm.$nextTick()
}

describe('Login mounted interactions', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('keeps the submit button disabled while login is pending', async () => {
    let resolveLogin
    mockLogin.mockReturnValueOnce(new Promise((resolve) => { resolveLogin = resolve }))
    const wrapper = mount(Login, { global: { stubs: globalStubs } })
    wrapper.vm.form.username = 'kylin'
    wrapper.vm.form.password = 'secret'
    await emitCaptchaVerified(wrapper)

    const submit = wrapper.find('form')
    await submit.trigger('submit')
    await flushPromises()

    expect(mockLogin).toHaveBeenCalledWith('kylin', 'secret', { captchaId: 'captcha-id', captchaX: 128 })
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeDefined()

    resolveLogin(true)
    await flushPromises()
    expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
    expect(mockReplace).toHaveBeenCalledWith('/dashboard')
    wrapper.unmount()
  })

  it('requires a completed slider verification before submitting', async () => {
    const wrapper = mount(Login, { global: { stubs: globalStubs } })

    await wrapper.vm.handleLogin()
    await flushPromises()

    expect(mockLogin).not.toHaveBeenCalled()
    expect(wrapper.find('.login-error').text()).toContain('请先完成滑动验证')
    wrapper.unmount()
  })

  it('renders the login error returned by the store', async () => {
    mockLogin.mockResolvedValueOnce(false)
    const wrapper = mount(Login, { global: { stubs: globalStubs } })
    await emitCaptchaVerified(wrapper)

    await wrapper.vm.handleLogin()
    await flushPromises()

    expect(wrapper.find('.login-error').text()).toContain('用户名或密码错误')
    wrapper.unmount()
  })

  it('shows the two-factor step and completes login with a verification code', async () => {
    mockLogin.mockResolvedValueOnce({ require2fa: true, token: 'challenge-token' })
    mockVerifyTwoFactor.mockResolvedValueOnce(true)
    const wrapper = mount(Login, { global: { stubs: globalStubs } })
    wrapper.vm.form.username = 'kylin'
    wrapper.vm.form.password = 'secret'
    await emitCaptchaVerified(wrapper)

    await wrapper.vm.handleLogin()
    await flushPromises()

    expect(wrapper.text()).toContain('两步验证')
    expect(wrapper.find('.slider-captcha-stub').exists()).toBe(false)

    wrapper.vm.twoFactorForm.code = '123456'
    await wrapper.vm.handleVerifyTwoFactor()
    await flushPromises()

    expect(mockVerifyTwoFactor).toHaveBeenCalledWith('123456')
    expect(mockReplace).toHaveBeenCalledWith('/dashboard')
    wrapper.unmount()
  })

  it('returns to the password form when the two-factor step is cancelled', async () => {
    mockLogin.mockResolvedValueOnce({ require2fa: true, token: 'challenge-token' })
    const wrapper = mount(Login, { global: { stubs: globalStubs } })
    await emitCaptchaVerified(wrapper)

    await wrapper.vm.handleLogin()
    await flushPromises()
    expect(wrapper.text()).toContain('两步验证')

    wrapper.vm.cancelTwoFactor()
    await flushPromises()

    expect(mockCancelTwoFactor).toHaveBeenCalled()
    expect(wrapper.find('.slider-captcha-stub').exists()).toBe(true)
    wrapper.unmount()
  })

  it('uses the light brand mark on the dark login introduction panel', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'src/views/Login.vue'), 'utf8')
    expect(source).toContain('/logo-coffee-code-white.svg')
    expect(source).not.toContain('/logo-coffee-code.png')
  })
})
