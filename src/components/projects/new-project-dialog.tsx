"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createProjectAction } from "@/actions/projects";
import { Callout } from "@/components/ui/callout";
import { ModalDialog } from "@/components/ui/modal-dialog";

interface NewProjectDialogProps {
  open: boolean;
  onClose: () => void;
}

export function NewProjectDialog({ open, onClose }: NewProjectDialogProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [clientName, setClientName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [githubIdentity, setGithubIdentity] = useState("github-akin202");
  const [prodUrl, setProdUrl] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleNameChange(val: string) {
    setName(val);
    if (!slug || slug === autoSlug(name)) {
      setSlug(autoSlug(val));
    }
  }

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await createProjectAction({
        name,
        slug,
        clientName,
        repoUrl,
        githubIdentity,
        prodUrl,
        description,
        status: "active",
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      onClose();
      setName("");
      setSlug("");
      setClientName("");
      setRepoUrl("");
      setProdUrl("");
      setDescription("");
      router.push(`/projects/${res.data?.slug ?? slug}`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="New Project"
      description="Register a project and auto-create local, preview, and production env vaults."
    >
      <form onSubmit={handleCreate} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="proj-name" className="field-label">
              Project Name *
            </label>
            <input
              id="proj-name"
              name="name"
              required
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Flag Skool"
              className="field"
            />
          </div>
          <div>
            <label htmlFor="proj-slug" className="field-label">
              Slug *
            </label>
            <input
              id="proj-slug"
              name="slug"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="flag-skool"
              className="field font-mono"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="proj-client" className="field-label">
              Client / Venture
            </label>
            <input
              id="proj-client"
              name="clientName"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="FlagIQ Internal"
              className="field"
            />
          </div>
          <div>
            <label htmlFor="proj-gh-id" className="field-label">
              GitHub Identity
            </label>
            <input
              id="proj-gh-id"
              name="githubIdentity"
              value={githubIdentity}
              onChange={(e) => setGithubIdentity(e.target.value)}
              placeholder="github-akin202"
              className="field font-mono"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="proj-repo" className="field-label">
              Repository URL
            </label>
            <input
              id="proj-repo"
              name="repoUrl"
              type="url"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/..."
              className="field"
            />
          </div>
          <div>
            <label htmlFor="proj-prod" className="field-label">
              Production URL
            </label>
            <input
              id="proj-prod"
              name="prodUrl"
              type="url"
              value={prodUrl}
              onChange={(e) => setProdUrl(e.target.value)}
              placeholder="https://..."
              className="field"
            />
          </div>
        </div>

        <div>
          <label htmlFor="proj-desc" className="field-label">
            Notes
          </label>
          <textarea
            id="proj-desc"
            name="description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="field"
          />
        </div>

        {formError ? <Callout tone="danger">{formError}</Callout> : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="btn btn-glass"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary"
          >
            {submitting ? "Creating..." : "Create Project"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

function autoSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}
