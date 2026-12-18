import { chooseDiagramContent } from '../../../../src/contexts/agent/application/dto/AgentDiagramSelection'

const content = { title: 'Overview', nodes: [{ id: 'x', label: 'Input' }] }
it.each([
  ['按时间梳理这次故障从发生到恢复的过程', 'timeline'],
  ['In chronological order, what happened during this outage?', 'timeline'],
  ['How long did each request take, and which ones overlapped?', 'waterfall'],
  ['Explain the architecture of the workflow engine', 'architecture'],
  ['接口调用从发起到返回，各个阶段分别花了多久？', 'waterfall'],
  ['回顾这次故障的事件时间线', 'timeline'],
  ['一次请求的各阶段耗时分布', 'waterfall'],
  ['Which spans overlap in the request waterfall?', 'waterfall'],
  ['What is the incident timeline?', 'timeline'],
  ['点击运行之后发生了什么？', 'sequence'],
  ['What happens after I press Run?', 'sequence'],
  ['工作流节点如何从等待变成成功或失败？', 'state'],
  ['用思维导图总结这个模块的依赖关系', 'mind-map'],
  ['帮我梳理项目知识结构', 'mind-map'],
  ['Show the relationship between users and orders tables', 'er'],
  ['画出架构图说明工作流步骤', 'architecture'],
  ['画一张泳道图说明调用顺序', 'swimlane'],
  ['画一张流程图说明时间线是如何生成的', 'flow'],
  ['画一张流程图说明如何使用时间线', 'flow'],
  ['发布的时间线是怎么生成的？请用流程图解释', 'flow'],
  ['时间线和流程图有什么区别？请用流程图说明', 'flow'],
  ['Draw a sequence diagram of the release timeline', 'sequence'],
  ['Draw a sequence diagram showing how to use a timeline', 'sequence'],
  ['Show the release timeline as a sequence diagram', 'sequence'],
  ['用时间线展示流程图的演变', 'timeline'],
  ['Create a mind map of the waterfall chart and timeline features', 'mind-map'],
  ['Show the call sequence of a dependency update', 'sequence'],
  ['Please give an overview', 'architecture']
])('selects the view answering “%s”', (question, kind) => {
  expect(chooseDiagramContent({ ...content, question })).toEqual({ ...content, kind, edges: [] })
})
it('preserves the original omitted-kind contract without an intent', () => {
  expect(chooseDiagramContent(content)).toEqual({ ...content, edges: [] })
})
it('keeps an explicit kind even when the question requests another diagram', () => {
  expect(chooseDiagramContent({ ...content, kind: 'er', question: '画一张流程图' }).kind).toBe('er')
})
