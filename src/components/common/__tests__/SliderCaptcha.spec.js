import { flushPromises, mount } from '@vue/test-utils'

import SliderCaptcha from '../SliderCaptcha.vue'
import { getLoginCaptcha } from '@/api/auth'

jest.mock('@/api/auth', () => ({
  getLoginCaptcha: jest.fn()
}))

const challengePayload = {
  enabled: true,
  captcha_id: 'captcha-id',
  bg_image: 'data:image/png;base64,AAAA',
  piece_image: 'data:image/png;base64,BBBB',
  image_width: 320,
  image_height: 160,
  piece_size: 56,
  piece_y: 24,
  expires_in: 120
}

describe('SliderCaptcha', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('loads the challenge and emits the slider offset after dragging', async () => {
    getLoginCaptcha.mockResolvedValueOnce(challengePayload)
    const wrapper = mount(SliderCaptcha, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.find('.slider-captcha__bg').attributes('src')).toBe(challengePayload.bg_image)
    expect(wrapper.find('.slider-captcha__piece').attributes('src')).toBe(challengePayload.piece_image)

    const track = wrapper.find('.slider-captcha__track').element
    const handle = wrapper.find('.slider-captcha__handle').element
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 300 })
    Object.defineProperty(handle, 'clientWidth', { configurable: true, value: 44 })

    await wrapper.find('.slider-captcha__handle').trigger('pointerdown', { clientX: 100, button: 0, pointerId: 1 })
    await wrapper.find('.slider-captcha__handle').trigger('pointermove', { clientX: 228, pointerId: 1 })
    await wrapper.find('.slider-captcha__handle').trigger('pointerup', { clientX: 228, pointerId: 1 })

    const emitted = wrapper.emitted('verified')
    expect(emitted).toHaveLength(1)
    expect(emitted[0][0]).toEqual({ captchaId: 'captcha-id', captchaX: 132 })
    // 验证完成后整个验证区域折叠为紧凑的「已验证」状态
    expect(wrapper.find('.slider-captcha__stage').exists()).toBe(false)
    expect(wrapper.find('.slider-captcha__track').exists()).toBe(false)
    const verified = wrapper.find('.slider-captcha__verified')
    expect(verified.exists()).toBe(true)
    expect(verified.text()).toContain('已验证')
    wrapper.unmount()
  })

  it('restores the puzzle when the verified state requests a new challenge', async () => {
    getLoginCaptcha
      .mockResolvedValueOnce(challengePayload)
      .mockResolvedValueOnce({ ...challengePayload, captcha_id: 'second-captcha' })
    const wrapper = mount(SliderCaptcha, { attachTo: document.body })
    await flushPromises()

    const track = wrapper.find('.slider-captcha__track').element
    const handle = wrapper.find('.slider-captcha__handle').element
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 300 })
    Object.defineProperty(handle, 'clientWidth', { configurable: true, value: 44 })
    await wrapper.find('.slider-captcha__handle').trigger('pointerdown', { clientX: 100, button: 0, pointerId: 1 })
    await wrapper.find('.slider-captcha__handle').trigger('pointermove', { clientX: 228, pointerId: 1 })
    await wrapper.find('.slider-captcha__handle').trigger('pointerup', { clientX: 228, pointerId: 1 })
    expect(wrapper.find('.slider-captcha__verified').exists()).toBe(true)

    await wrapper.find('.slider-captcha__verified .slider-captcha__refresh').trigger('click')
    await flushPromises()

    expect(getLoginCaptcha).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.slider-captcha__verified').exists()).toBe(false)
    expect(wrapper.find('.slider-captcha__stage').exists()).toBe(true)
    expect(wrapper.find('.slider-captcha__bg').attributes('src')).toBe(challengePayload.bg_image)
    wrapper.unmount()
  })

  it('does not emit a proof for a click without dragging', async () => {
    getLoginCaptcha.mockResolvedValueOnce(challengePayload)
    const wrapper = mount(SliderCaptcha)
    await flushPromises()

    await wrapper.find('.slider-captcha__handle').trigger('pointerdown', { clientX: 10, button: 0, pointerId: 1 })
    await wrapper.find('.slider-captcha__handle').trigger('pointerup', { clientX: 10, pointerId: 1 })

    expect(wrapper.emitted('verified')).toBeUndefined()
    wrapper.unmount()
  })

  it('skips verification when the backend disables the captcha', async () => {
    getLoginCaptcha.mockResolvedValueOnce({ enabled: false })
    const wrapper = mount(SliderCaptcha)
    await flushPromises()

    expect(wrapper.emitted('verified')[0][0]).toEqual({ disabled: true })
    expect(wrapper.find('.slider-captcha__stage').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows a retry state when the challenge fails to load', async () => {
    getLoginCaptcha.mockRejectedValueOnce(new Error('network'))
    const wrapper = mount(SliderCaptcha)
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('滑动验证加载失败')
    expect(wrapper.find('.slider-captcha__handle').exists()).toBe(false)
    wrapper.unmount()
  })
})
