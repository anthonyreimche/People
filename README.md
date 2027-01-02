# People

A Safelight extension that finds the faces in your photos, groups the ones that look alike and lets you name them. A name becomes a keyword on every photo the person is in, so the grid, the Keywords panel and your files carry it.

## Privacy

Everything runs on this computer. Your photos and the faces in them are never uploaded. The two models that find and compare faces are downloaded once, the first time you scan, and are kept by Safelight; that download is the only network use.

### What is kept, and where

- **The faces** found in each photo are in the project's working folder, in `.safelight/local-blobs/`, one `….people.faces.bin` file per photo. For each face it holds where it is in the photo, how sure the finder was, a small picture of it, 128 numbers that describe how it looks, and the number of the person it was put with. When Safelight keeps a project's catalogue on this computer instead of beside the photos, the files are there.
- **The people** are in Safelight's settings on this computer, not in the project: each person's number, the name you gave them, whether you set them aside, and the list of keywords People wrote and on which photos.
- **The names you give** are keywords on your photos, like any you type. They go wherever your keywords go: the project's history, Studio Collab, exports and sidecar files. The step a naming makes in **Undo** has the name in it, and is gone once you close the project.

### What goes along when you share

- **The project's history never holds faces**, so they aren't sent when you push it to a remote or share a branch in Studio Collab. Going back to an older version, or switching branches, neither deletes the faces you have nor brings back old ones.
- **Versions saved with People 1.2 or earlier do hold them.** That is every version saved in a project with a history after you scanned its photos. People 1.3.0 moves the faces out of the next version by itself, without a new scan. To take them out of the versions already saved, use **Take faces out of the project history** in Preferences ▸ Extensions ▸ People. Safelight says how many versions hold some and asks first, because the versions are changed for good: everything else in them stays, but they get new ids.
- **Copies you already pushed or shared can't be called back.** They keep the faces, and merging from a remote or a teammate that still has the old versions brings those versions back into this project's history. To share the history again, push it to a new, empty remote.
- **Copying the whole project folder**, or keeping it on a shared or synced drive, takes `.safelight` and the faces in it along. Use **Forget all face data** first if they shouldn't go.

### Forgetting

**Forget all face data** (at the end of Preferences ▸ Extensions ▸ People) deletes all of it, and everyone you named, merged or set aside. It goes now in the open project; in any other project the old faces are ignored and deleted the next time that project is opened with People, and another open window lets go of them at once. Person numbers are never used again, so nothing forgotten can be attached to someone new. It doesn't reach versions already saved in a project's history: **Take faces out of the project history** does that, one project at a time. When Safelight restores an earlier catalogue or moves one back beside the photos, it first saves what it replaces in the project's working folder, in a folder whose name starts with `before-`, and that can hold faces too. Uninstalling People deletes the people and their names but leaves the faces in your projects, so forget them first if you want them gone. The same dialog has a second button, **Forget faces and keywords**, that also takes the People keywords off the photos they were written on (one undo step). People keeps a short list of the keywords it wrote, so a later Forget that removes them can still remove them after an earlier one that kept them; keywords you added yourself stay, and so do your photos.

## How to use it

1. Select photos in the Library and open **People**.
2. Click **Scan**. The first time, People downloads its two face models (about 10 MB together) and keeps them. Then it reads each photo in turn: finds the faces, and describes each one. **Scan all … photos shown** scans every photo the grid shows, in the open folder with its filters on, skipping those already scanned. A progress bar and **Cancel** are in the panel and in the notice at the bottom of the window. A photo that has been scanned is not scanned again unless its file has changed, so scan as much or as little as you like, and add more later. You can also right-click photos in the grid and choose **Scan for faces**.
3. The people found are listed under **Unnamed**, the most photos first. Click a person to show only their photos in the grid, and their faces are listed below the list.
4. Double-click an unnamed person, or press F2 on it, and type a name. People writes the name as a keyword on each photo they are in, and moves them to **People**. Typing the name of someone who is already named joins the two. Double-clicking a named person renames them: the keyword changes on every photo, in one undo step.
5. Faces found in photos you scan later are matched to the people you have named, and given their keyword.

![People scans four photos and finds the one face, in a studio portrait; it is given the name Anthony, and a click on the name leaves only that photo in the grid.](media/clip-name.webp)

### Fixing a mistake

- **Ctrl+Z** takes back a naming, rename, merge, removal of a name, a face taken out, or the keywords given to a new face, and People's own list follows it.
- **Remove name** (∅ on a named row) takes the name off: the keyword leaves their photos and they go back to **Unnamed**, kept together.
- **Merge** (⇄ on a row) joins a person to another: click it, then click the person they are the same as. The one you click keeps its name. If a name was lost to a merge, its keyword is taken off the photos it was on, and the kept name is written on all of them.
- **Not this person** (✕ on a face, under the list) takes a wrong face out of the group. It becomes a person of its own, and a named person's keyword is taken off its photo unless another face in that photo is theirs.
- **✕** on an unnamed person sets them aside: they leave the list and the grid marker, and wait under **Set aside**, where **Restore** brings them back.
- **Clear person filter** shows the whole grid again.

## Preferences

In Preferences ▸ Extensions ▸ People:

- **Same-person threshold** is how alike two faces must look to be grouped. The default, 0.363, is the value the face model was tested with. Lower groups more, and mixes different people more often; higher keeps people apart, and splits one person into several.
- **Face confidence** is how sure the finder must be that something is a face. It applies to photos scanned from then on.
- **Keyword for a name** is the name alone (the default) or `People|Name`. Hierarchical Keywording reads photos' plain keywords and files them in its own tree, so the plain name shows there, and you can file it under a People branch once. Choose `People|Name` for tools that read the `|` as a path. Keywords already written stay as they are, and a rename or **Remove name** takes off the form that was written.
- **Keyword new faces that match a named person** is on by default. Turn it off to have new faces wait in the list for you to name them.
- **Scan photos as they are imported** is off by default. Photos already in the project are never scanned by it.
- **Mark photos with unnamed faces in the grid** is off by default. It puts a small ☺ and a count on thumbnails whose faces have no name yet.
- **Show unnamed people in at least this many photos** leaves out people seen once, mostly strangers in the background. The default is 2. The panel says how many are left out, with a **Show them** button that sets it to 1.

## Things to know

- Faces smaller than 32 px in the 2048 px frame People reads are left out: too small to tell apart. A photo is read as Safelight draws it, with its edit, but whole and uncropped.
- A scan takes a fraction of a second to a second or two per photo on a recent computer, and works through a large library in the background at its own pace. Scan a selection first.
- People can be wrong, as any face matching can: it mixes up relatives and people of similar looks, and splits a person photographed at very different ages, angles or light. Merge and **Not this person** are there for that.
- The groups of unnamed faces are made from the faces kept with the photos, in a background worker, and kept: naming, merging or setting aside one person doesn't group the rest again. Two groups are joined, and a face added to a group, only when its faces are like each other on average, so people who share a look aren't chained into one. A name, a merge or a face you took out is kept.
- When you save a photo's file again in another app, it counts as not scanned, and the next scan that includes it reads it again. Nothing is read until you scan. The people you named keep their faces in it. If no face in it now is clearly theirs, the name and its keyword stay: the scan's notice says whose, and the face from before is dimmed in their list. Take it out with **✕** if they are no longer in the photo, or give the name to another face in it.
- Faces are kept with each photo, not in the keywords. Removing a keyword by hand doesn't change who People thinks is in the photo.

## The models

- **YuNet**, a face finder (MIT licence, Shiqi Yu), finds each face and its eyes, nose and mouth corners.
- **SFace**, in its 8-bit form (Apache-2.0 licence, Yaoyao Zhong), describes an aligned face as 128 numbers.

Both are from OpenCV Zoo, downloaded from a fixed commit and checked against their SHA-256 each time they are read. See `THIRD-PARTY-NOTICES.md`.

## Languages

From 1.2.0, on Safelight 3.2.11 or newer, the panel, the grid marker, Preferences ▸ People and People's notices follow Safelight's language: English, French, German, Simplified Chinese and Traditional Chinese. The translations are in `locales/`, keyed by the English text. Undo's step names stay in English, because they are saved with the edit, and the keyword root `People` stays as it is, because it is written on your photos.

## Credits and licence

GPL-3.0-or-later. See `LICENSE`. The models are from the OpenCV Zoo project (https://github.com/opencv/opencv_zoo), and the runtime is ONNX Runtime Web from Microsoft.
