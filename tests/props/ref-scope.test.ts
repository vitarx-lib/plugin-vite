/**
 * 职责：验证 JSX 只按标识符的词法绑定判断是否需要解包。
 */
import { expect, it } from 'vitest'
import { compile } from '../test-utils.js'

it('分别处理同名普通参数与 computed 绑定', async (): Promise<void> => {
  const result = await compile(`
    import { computed } from 'vitarx'
    function createColumns(actions) {
      return row => <OrderOperations row={row} actions={actions} />
    }
    function OrderOperations(props) {
      const actions = computed(() => props.visibleActions)
      return <Button actions={actions} />
    }
  `)

  expect(result).toContain('return unref(actions);')
  expect(result).toContain('return actions.value;')
})
