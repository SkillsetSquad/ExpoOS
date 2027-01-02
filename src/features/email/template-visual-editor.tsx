'use client';

import { Node, type Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { EditorContent, useEditorState } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/features/workspace/components/forms';

const emailAction = Node.create({
  name: 'emailAction',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { label: { default: 'Continue', rendered: false } };
  },
  parseHTML() {
    return [
      {
        tag: 'div[data-email-action="true"]',
        getAttrs: (element) => ({ label: element.textContent ?? '' })
      }
    ];
  },
  renderHTML({ node }) {
    return ['div', { 'data-email-action': 'true' }, node.attrs.label];
  }
});

export const emailEditorExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2] },
    code: false,
    codeBlock: false,
    horizontalRule: false,
    strike: false,
    link: {
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      defaultProtocol: 'https',
      HTMLAttributes: { target: null, rel: null, class: null }
    }
  }),
  emailAction
];

function editableAction(editor: Editor) {
  const doc = editor.state.doc;
  let index = 0;
  let position = 0;
  while (index < doc.childCount) {
    const node = doc.child(index);
    if (node.type.name === 'emailAction') return { node, index, position };
    position += node.nodeSize;
    index += 1;
  }
  return null;
}

function moveAction(editor: Editor, direction: -1 | 1) {
  const action = editableAction(editor);
  const { doc, tr } = editor.state;
  if (!action || action.index + direction < 0 || action.index + direction >= doc.childCount) return;
  const other = doc.child(action.index + direction);
  const earlier = direction < 0 ? action.position - other.nodeSize : action.position;
  const later = earlier + action.node.nodeSize + other.nodeSize;
  const replacement = direction < 0 ? [action.node, other] : [other, action.node];
  tr.replaceWith(earlier, later, replacement);
  tr.setSelection(NodeSelection.create(tr.doc, direction < 0 ? earlier : earlier + other.nodeSize));
  editor.view.dispatch(tr);
}

export function TemplateVisualEditor({
  editor,
  actionLabel,
  openLink
}: {
  editor: Editor;
  actionLabel: string | null;
  openLink: () => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const action = editableAction(editor);
      return {
        action: action && {
          label: String(action.node.attrs.label),
          canMoveUp: action.index !== 0,
          canMoveDown: action.index !== editor.state.doc.childCount - 1
        },
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        underline: editor.isActive('underline'),
        heading: editor.isActive('heading', { level: 2 }),
        bulletList: editor.isActive('bulletList'),
        orderedList: editor.isActive('orderedList')
      };
    }
  });
  const controls = [
    ['Bold', state.bold, () => editor.chain().focus().toggleBold().run()],
    ['Italic', state.italic, () => editor.chain().focus().toggleItalic().run()],
    ['Underline', state.underline, () => editor.chain().focus().toggleUnderline().run()],
    ['Heading', state.heading, () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    ['Bulleted list', state.bulletList, () => editor.chain().focus().toggleBulletList().run()],
    ['Numbered list', state.orderedList, () => editor.chain().focus().toggleOrderedList().run()]
  ] as const;

  function setLabel(label: string) {
    const action = editableAction(editor);
    if (action)
      editor.view.dispatch(editor.state.tr.setNodeMarkup(action.position, undefined, { label }));
  }

  function insertAction() {
    const { $from } = editor.state.selection;
    editor
      .chain()
      .focus()
      .insertContentAt($from.depth ? $from.after(1) : $from.pos, {
        type: 'emailAction',
        attrs: { label: actionLabel }
      })
      .run();
  }

  return (
    <div className='space-y-3'>
      <div className='flex flex-wrap gap-2' role='group' aria-label='Body formatting'>
        {controls.map(([label, active, command]) => (
          <Button
            key={label}
            type='button'
            variant={active ? 'secondary' : 'outline'}
            aria-pressed={active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={command}
          >
            {label}
          </Button>
        ))}
        <Button
          type='button'
          variant='outline'
          onMouseDown={(event) => event.preventDefault()}
          onClick={openLink}
        >
          Link
        </Button>
      </div>
      <EditorContent
        editor={editor}
        className={[
          'border-input rounded-lg border bg-background p-4 text-sm',
          '[&_.tiptap]:min-h-48 [&_.tiptap]:outline-none [&_.tiptap>*+*]:mt-3',
          '[&_h1]:text-2xl [&_h2]:text-lg [&_h1]:font-semibold [&_h2]:font-semibold',
          '[&_ol]:list-decimal [&_ul]:list-disc [&_ol]:pl-6 [&_ul]:pl-6 [&_a]:underline',
          '[&_[data-email-action]]:bg-secondary [&_[data-email-action]]:text-secondary-foreground',
          '[&_[data-email-action]]:w-fit [&_[data-email-action]]:rounded-md [&_[data-email-action]]:px-4',
          '[&_[data-email-action]]:py-2 [&_[data-email-action]]:font-semibold',
          '[&_.ProseMirror-selectednode]:ring-2 [&_.ProseMirror-selectednode]:ring-ring'
        ].join(' ')}
      />
      {actionLabel &&
        (state.action ? (
          <div className='grid items-end gap-2 sm:grid-cols-[1fr_auto_auto]'>
            <Field label='Action button label'>
              <Input
                maxLength={120}
                value={state.action.label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </Field>
            <Button
              type='button'
              variant='outline'
              disabled={!state.action.canMoveUp}
              onClick={() => moveAction(editor, -1)}
            >
              Move button up
            </Button>
            <Button
              type='button'
              variant='outline'
              disabled={!state.action.canMoveDown}
              onClick={() => moveAction(editor, 1)}
            >
              Move button down
            </Button>
          </div>
        ) : (
          <Button type='button' variant='outline' onClick={insertAction}>
            Insert action button
          </Button>
        ))}
    </div>
  );
}
