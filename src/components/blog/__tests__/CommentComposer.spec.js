import { mount } from '@vue/test-utils'
import CommentComposer from '../CommentComposer.vue'

describe('CommentComposer', () => {
  it('shows identity fields without optional labels and emits all values after content validation', async () => {
    const wrapper = mount(CommentComposer)
    const inputs = wrapper.findAll('input')
    await inputs[0].setValue('访客')
    await inputs[1].setValue('visitor@example.com')
    await inputs[2].setValue('https://example.com')
    await wrapper.find('textarea').setValue('很有帮助')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.emitted('submit')[0][0]).toEqual({
      nickname: '访客',
      email: 'visitor@example.com',
      website: 'https://example.com',
      content: '很有帮助',
      hp: ''
    })
    const honeypot = wrapper.find('input[name="hp"]')
    expect(honeypot.exists()).toBe(true)
    expect(honeypot.element.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(wrapper.text()).not.toContain('可选')
    expect(wrapper.text()).toContain('昵称：')
    expect(wrapper.text()).toContain('邮箱：')
    expect(wrapper.text()).toContain('网址：')
    expect(wrapper.findAll('.comment-composer__fields > .comment-composer__field')).toHaveLength(3)
  })

  it('does not emit empty comments and explains the validation state', async () => {
    const wrapper = mount(CommentComposer)
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.find('[role="alert"]').text()).toContain('请输入评论内容')
  })

  it('emits the honeypot value so the backend can reject automated submissions', async () => {
    const wrapper = mount(CommentComposer)
    await wrapper.find('input[name="hp"]').setValue('bot-filled-value')
    await wrapper.find('textarea').setValue('正常评论内容')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.emitted('submit')[0][0].hp).toBe('bot-filled-value')
  })
})
