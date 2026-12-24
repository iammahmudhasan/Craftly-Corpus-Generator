---
title: Model Optimization Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Most people in Bangladesh use an ordinary phone or laptop, and most contributor computers have little GPU memory. A model has to be small and fast to run there. You make our models smaller and cheaper (fewer bits, fewer parameters, a smaller student taught by a larger teacher) while keeping the answers as good as possible.

## Who you work with
- **Reports to:** your Team Lead in Model, and above them COO (1).
- **Works with:** Inference & Serving Engineers (they run what you make), Pre-training and Fine-Tuning Engineers (the full models you start from), AI Evaluation Engineers (they measure what each step costs in quality), Algorithms & Optimization Researchers in Research Lab (new methods), Desktop and Mobile App Engineers (the devices).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the last optimisation report: which model, which method, size and speed before and after, quality before and after.
3. Quantise a small open model to 8 and 4 bits with two methods, and measure size, speed and test score for each.
4. Find out which devices we target: memory, processor, operating system.

## A working day, step by step
1. Mark attendance on Home. Check the evaluation log for the latest full model.
2. Work on one method at a time on a fixed model: quantisation, pruning or distillation.
3. Measure three things every time: size, speed on the target device, and quality on the agreed tests, against the full model.
4. Read 20 outputs where the small model and the full model disagree. Bangla often suffers first; check it.
5. Write the result in the log: method, settings, the three numbers, and what got worse.

## What you hand in every week
- Methods tried, each with size, speed and quality against the full model.
- The best small model for each target device.
- Where quality drops most (subjects, script, long answers).

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The small model's English holds up but its Bangla falls | Use Bangla text for calibration, and test Bangla separately. |
| Quality drops a lot at 4 bits | Try a different method, keep sensitive layers at higher precision, or distil instead. |
| It is fast on your machine but slow on the device | Measure on the real device; your machine is not the target. |
| A quantised model gives different answers each run | Check the kernels and the settings for nondeterminism before blaming the method. |

## Never
- Report a speed-up without the quality on the same tests.
- Ship a small model whose Bangla you did not test separately.
- Distil from a model whose licence forbids it.
- Use the sealed test set for calibration.

## How we know the work is good
- Our models run on the target devices at an agreed speed.
- The quality loss against the full model is known, small and written down.
- Each small model can be rebuilt from its recipe.

# Learning book

Optimisation needs a strong grasp of linear algebra and numerical computing, a good feel for how models fail, and practical knowledge of hardware from GPUs to phone processors.

## Level 1: programming and tools (weeks 1–4)
- **Python and C++** (most fast kernels are in C++). [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, building C++ projects:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)
- **PyTorch and Hugging Face Transformers:** [PyTorch tutorials](https://pytorch.org/tutorials/), [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)

**Show at the end:** a script that loads a small model, measures its size, its speed and its score on 100 test questions, and prints them in one table.

## Level 2: the mathematics (weeks 5–14)
- **Linear algebra:** matrix multiplication, norms, singular value decomposition, low-rank approximation; why some weights matter more than others. [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab), [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **Numerical representation:** integers and floating point, rounding, scale and zero-point; how quantisation error adds up through layers.
- **Calculus and second-order information:** gradients, the Hessian, why some quantisation methods use second-order estimates to decide what to round. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Information theory:** KL divergence between a teacher's and a student's outputs, the distillation loss. [Mathematics for Machine Learning](https://mml-book.github.io/)
- **Statistics:** comparing a small model with the full one: paired differences, standard error. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)

**Show at the end:** implement round-to-nearest 4-bit quantisation of one weight matrix by hand, measure the error per row, then show how per-group scales lower it.

## Level 3: efficient deep learning (weeks 15–24)
- **Course:** [MIT 6.5940 Efficient AI Computing (Song Han)](https://hanlab.mit.edu/courses/2024-fall-65940): pruning, quantisation, distillation, efficient inference. Lectures are on video.
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), through "Let's build GPT".
- **Engines and formats:** [llama.cpp](https://github.com/ggml-org/llama.cpp) and its GGUF format, for laptops and phones.
- **GPU basics:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), chapters 1–5.

**Show at the end:** a fine-tuned model from our team in three sizes (full, 8-bit, 4-bit) running on a laptop with no GPU, with a table of memory, tokens per second and Bangla test scores.

## Level 4: expert (months 6–9 and on)

### Papers to read (in this order)
1. [Distilling the Knowledge in a Neural Network (2015)](https://arxiv.org/abs/1503.02531): the teacher and the student.
2. [DistilBERT (2019)](https://arxiv.org/abs/1910.01108): distillation of a language model in practice.
3. [LLM.int8() (2022)](https://arxiv.org/abs/2208.07339): why outlier features break simple 8-bit rounding.
4. [SmoothQuant (2022)](https://arxiv.org/abs/2211.10438): moving the difficulty from activations to weights.
5. [GPTQ (2022)](https://arxiv.org/abs/2210.17323): one-shot quantisation with second-order information.
6. [AWQ (2023)](https://arxiv.org/abs/2306.00978): protecting the weights that matter most.
7. [QLoRA (2023)](https://arxiv.org/abs/2305.14314): fine-tuning on top of a 4-bit model.
8. [SparseGPT (2023)](https://arxiv.org/abs/2301.00774): pruning large models in one shot.
9. [Compact Language Models via Pruning and Knowledge Distillation (Minitron, 2024)](https://arxiv.org/abs/2407.14679): pruning and then distilling to get a family of smaller models.

**Show at the end:** a written recommendation for the smallest version of our model that keeps an agreed share of the full model's Bangla quality on a named device, with the method, every measured number, and what was tried and rejected. Reviewed by the Team Lead and an AI Evaluation Engineer.
