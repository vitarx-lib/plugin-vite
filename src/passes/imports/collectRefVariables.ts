/**
 * 职责：按词法绑定识别 JSX 可以静态解包的引用，未知类型交由运行时处理。
 */
import type { Binding, NodePath, TraverseOptions } from '@babel/traverse'
import * as t from '@babel/types'
import { REF_APIS, RESPONSIVE_MODULES } from '../../constants/index.js'

/**
 * 标识符引用能静态确定的类型。
 */
type ReferenceKind = 'ref' | 'nonRef' | 'unknown'

/**
 * 识别响应式 API 调用
 *
 * 已有本地绑定时只认可实际导入的响应式 API。未绑定的原名保留自动导入用法。
 *
 * @param callee 调用的标识符
 * @param declaration 变量声明及其词法作用域
 * @returns 响应式 API 原名，无法确认时为空
 */
function resolveRefApi(
  callee: t.Identifier,
  declaration: NodePath<t.VariableDeclarator>
): string | null {
  const binding = declaration.scope.getBinding(callee.name)
  if (!binding) return findRefApi(callee.name)
  if (!binding.path.isImportSpecifier() || binding.path.parent.type !== 'ImportDeclaration') {
    return null
  }
  const { node, parent } = binding.path
  if (parent.importKind === 'type' || node.importKind === 'type') return null
  if (!RESPONSIVE_MODULES.some(source => source === parent.source.value)) return null
  return findRefApi(t.isIdentifier(node.imported) ? node.imported.name : node.imported.value)
}

/**
 * 匹配已支持的响应式 API 名
 *
 * @param name 导入的原名或未绑定的调用名
 * @returns 支持的 API 名，无匹配时为空
 */
function findRefApi(name: string): string | null {
  return Object.values(REF_APIS).find(api => api === name) ?? null
}

/**
 * 根据声明判断绑定的引用类型
 *
 * 仅对初始化方式明确且未被重新赋值的绑定应用静态优化。函数参数保留运行时 unref。
 *
 * @param binding 使用点向外解析得到的最近绑定
 * @returns 可静态确认的引用类型
 */
function classifyBinding(binding: Binding): ReferenceKind {
  if (!binding.constant) return 'unknown'
  const declaration = binding.path
  if (declaration.isFunctionDeclaration() || declaration.isFunctionExpression()) return 'nonRef'
  if (!declaration.isVariableDeclarator()) return 'unknown'
  const { id, init } = declaration.node
  if (t.isIdentifier(id) && (t.isArrowFunctionExpression(init) || t.isFunctionExpression(init))) {
    return 'nonRef'
  }
  if (!t.isCallExpression(init) || !t.isIdentifier(init.callee)) return 'unknown'
  const api = resolveRefApi(init.callee, declaration)
  if (api === null) return 'unknown'
  return api === REF_APIS.TO_REFS && !t.isObjectPattern(id) ? 'unknown' : 'ref'
}

/**
 * 创建词法引用收集访问器
 *
 * 在 JSX 改写前记录原引用节点，避免转换移动节点后把引用重新解析到不同作用域。
 *
 * @param refReferences 已知 Ref 的引用节点
 * @param nonRefReferences 已知普通函数的引用节点
 * @returns 收集原始引用的 Babel 访问器
 */
export function collectVariableReferences(
  refReferences: WeakSet<t.Identifier>,
  nonRefReferences: WeakSet<t.Identifier>
): TraverseOptions {
  const kinds = new WeakMap<Binding, ReferenceKind>()
  return {
    Identifier(path): void {
      if (!path.isReferencedIdentifier()) return
      const binding = path.scope.getBinding(path.node.name)
      if (!binding) return
      const kind = kinds.get(binding) ?? classifyBinding(binding)
      kinds.set(binding, kind)
      if (kind === 'ref') refReferences.add(path.node)
      if (kind === 'nonRef') nonRefReferences.add(path.node)
    }
  }
}
