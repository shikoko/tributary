# Pictures for replies on issues

Each issue's pictures are in a folder named for it (`123/`), committed straight to this
branch. Replies link to a picture by the commit that added it:

    https://github.com/shikoko/tributary/raw/<sha>/123/<name>.png

so the link keeps working after the picture is gone from here. Every Monday the
**Issue reply pictures** workflow on `develop` removes the folders of issues closed more than
7 days ago. Never rewrite or delete this branch: the links need its commits.
