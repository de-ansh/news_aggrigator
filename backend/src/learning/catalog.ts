/** Curated original study prompts. Source links are public, official resources;
 * the reader does not execute code, fetch model weights or start training.
 */
export const PATHS=[{
  id:'karpathy-ai-engineering',
  title:'AI engineering: from first principles',
  curator:'Andrej Karpathy’s open repositories',
  description:'Seven projects from gradients and tokenization to model training and autonomous experiments.',
  steps:[
    {id:'micrograd',title:'micrograd',focus:'Gradients & backpropagation',goal:'Trace a scalar computation graph and understand why gradients accumulate.',
      exercise:'Build a tiny expression graph. Compare your backward-pass gradients with finite differences; write down what changes when you reuse an intermediate value.',resources:[{label:'Repository & README',url:'https://github.com/karpathy/micrograd'},{label:'Official backpropagation lecture',url:'https://www.youtube.com/watch?v=VMj-3S1tku0'}]},
    {id:'zero-to-hero',title:'Neural Networks: Zero to Hero',focus:'From neural networks to GPT',goal:'Connect next-token prediction, embeddings, loss, and gradient descent.',
      exercise:'Follow the notebooks in order. Rebuild a character-level bigram baseline and record train/validation loss before adding an MLP.',resources:[{label:'Course, notebooks & all lectures',url:'https://github.com/karpathy/nn-zero-to-hero'},{label:'Official GPT lecture',url:'https://www.youtube.com/watch?v=kCc8FmEb1nY'}]},
    {id:'minbpe',title:'minbpe',focus:'Tokenization',goal:'Understand how UTF-8 bytes become a learned vocabulary and how encoding differs from decoding.',
      exercise:'Run a small byte-pair encoding experiment on your laptop using invented technical text. Compare token counts for code, English and Unicode; check round-trip decoding.',resources:[{label:'Repository & README',url:'https://github.com/karpathy/minbpe'}]},
    {id:'nanogpt',title:'nanoGPT',focus:'Transformer architecture & training',goal:'Follow the training loop, causal attention, embeddings, and checkpointing in a compact implementation.',
      exercise:'Read the model and training entry points. Sketch tensor shapes through attention and the loss. If running anything, use a tiny local fixture and CPU-sized settings.',resources:[{label:'Repository & README',url:'https://github.com/karpathy/nanoGPT'},{label:'Official GPT lecture',url:'https://www.youtube.com/watch?v=kCc8FmEb1nY'}]},
    {id:'llmc',title:'llm.c',focus:'Low-level training & GPU systems',goal:'Understand forward/backward/update, memory layout and the distinction between CPU reference code and optimized CUDA kernels.',
      exercise:'Compare the reference implementation with the GPU path. Estimate activation and parameter memory for a tiny model; document a bottleneck rather than launching a costly GPU job.',resources:[{label:'Repository & README',url:'https://github.com/karpathy/llm.c'}]},
    {id:'nanochat',title:'nanochat',focus:'End-to-end language model lifecycle',goal:'Map tokenizer, pretraining, instruction tuning, evaluation and serving into one pipeline.',
      exercise:'Write a pipeline diagram and a resource/cost estimate for a small training experiment. Use a synthetic eval set and identify success metrics before considering any paid compute.',resources:[{label:'Repository & README',url:'https://github.com/karpathy/nanochat'}]},
    {id:'autoresearch',title:'autoresearch',focus:'Autonomous experiment loops',goal:'Study bounded experiment proposals, repeatable measurements, result selection and retaining a baseline.',
      exercise:'Design a five-run experiment ledger for a toy ML task: hypothesis, allowed change, fixed budget, metric and accept/reject decision. Keep execution manual in this workspace.',resources:[{label:'Repository & README',url:'https://github.com/karpathy/autoresearch'}]},
  ],
}] as const;
export function findStep(pathId:string,stepId:string){return PATHS.find(p=>p.id===pathId)?.steps.find(s=>s.id===stepId)}
