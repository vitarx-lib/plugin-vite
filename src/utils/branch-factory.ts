/**
 * Branch 调用工厂模块
 * 统一处理条件分支的生成
 * @module utils/branch-factory
 */
import * as t from '@babel/types'
import { isBooleanLiteral, isIdentifier } from '@babel/types'
import type { TransformContext } from '../context.js'
import { markImport } from '../context.js'
import {
  addPureComment,
  createArrowFunction,
  createBranchCall,
  createUnrefCall,
  getAlias
} from './ast-builders.js'

/**
 * 条件分支配置
 */
export interface BranchConfig {
  /** 条件表达式数组 */
  conditions: t.Expression[]
  /** 分支函数数组 */
  branches: t.ArrowFunctionExpression[]
  /** 是否使用 unref 包装标识符条件 */
  useRef?: boolean
}

/**
 * 创建 branch 调用
 * @param config - 分支配置
 * @param ctx - 转换上下文
 * @returns branch 调用表达式
 */
export function createBranch(config: BranchConfig, ctx: TransformContext): t.CallExpression {
  const { conditions, branches, useRef = true } = config

  markImport(ctx, 'branch')
  // unref 导入标记由 buildNestedCondition 内部统一管理

  const conditionExpr = buildNestedCondition(conditions, ctx, useRef)
  const branchAlias = getAlias(ctx.vitarxAliases, 'branch')

  return addPureComment(
    createBranchCall(createArrowFunction(conditionExpr), branches, branchAlias),
    ctx
  )
}

/**
 * 判断表达式是否需要括号包裹
 * 复杂表达式（逻辑运算、三元运算等）在三元条件中需要括号
 */
function needsParentheses(expr: t.Expression): boolean {
  const type = expr.type
  // 逻辑表达式、三元表达式、赋值表达式需要括号
  return (
    type === 'LogicalExpression' ||
    type === 'ConditionalExpression' ||
    type === 'AssignmentExpression' ||
    type === 'SequenceExpression' ||
    type === 'ArrowFunctionExpression'
  )
}

/**
 * 包装表达式（如需要则添加括号）
 */
function wrapExpression(expr: t.Expression): t.Expression {
  if (needsParentheses(expr)) {
    return t.parenthesizedExpression(expr)
  }
  return expr
}

/**
 * 构建嵌套条件表达式
 * 从后向前构建三元表达式链
 */
export function buildNestedCondition(
  conditions: t.Expression[],
  ctx: TransformContext,
  useRef: boolean = true
): t.Expression {
  if (conditions.length === 0) {
    return t.nullLiteral()
  }

  const unrefAlias = useRef ? getAlias(ctx.vitarxAliases, 'unref') : ''
  let result: t.Expression | null = null
  const lastIndex = conditions.length - 1

  for (let i = lastIndex; i >= 0; i--) {
    const condition = conditions[i]

    // v-else 的情况（布尔 true）
    if (isBooleanLiteral(condition) && condition.value) {
      result = t.numericLiteral(i)
      continue
    }

    // 构建条件表达式：对标识符进行三态解包
    // 已知 ref → .value（高效），已知非 ref → 原样（静态分析确定），未知 → unref()（安全）
    let conditionExpr: t.Expression
    if (useRef && isIdentifier(condition)) {
      if (ctx.refReferences.has(condition)) {
        // 已知 ref：直接使用 .value
        conditionExpr = t.memberExpression(condition, t.identifier('value'))
      } else if (ctx.nonRefReferences.has(condition)) {
        // 已知非 ref（函数等）：原样使用，无需解包
        conditionExpr = condition
      } else {
        // 未知标识符：使用 unref() 解包（非 ref 原样返回）
        markImport(ctx, 'unref')
        conditionExpr = createUnrefCall(condition, unrefAlias)
      }
    } else {
      // 复杂表达式：原样不解包，用户手动写 .value
      conditionExpr = condition
    }

    // 对复杂条件表达式添加括号
    const wrappedCondition = wrapExpression(conditionExpr)

    if (result === null) {
      result = t.conditionalExpression(wrappedCondition, t.numericLiteral(i), t.nullLiteral())
    } else {
      // 嵌套的三元表达式也需要括号
      const wrappedResult = wrapExpression(result)
      result = t.conditionalExpression(wrappedCondition, t.numericLiteral(i), wrappedResult)
    }
  }

  return result || t.nullLiteral()
}

/**
 * 创建简单的二元条件 branch（用于三元表达式）
 * @param condition - 条件表达式
 * @param consequent - 真值分支
 * @param alternate - 假值分支
 * @param ctx - 转换上下文
 * @returns branch 调用表达式
 */
export function createBinaryBranch(
  condition: t.Expression,
  consequent: t.Expression,
  alternate: t.Expression,
  ctx: TransformContext
): t.CallExpression {
  const conditions = [condition, t.booleanLiteral(true)]
  const branches = [createArrowFunction(consequent), createArrowFunction(alternate)]

  // 三元表达式不解包 ref，用户需手动写 .value
  // 这样 TypeScript 类型推导能正确检查 Ref<T> 参与运算的类型错误
  const useRef = false
  return createBranch({ conditions, branches, useRef }, ctx)
}
