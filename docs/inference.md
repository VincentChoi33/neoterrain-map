# Connect a SAM 3.1 server

Use the [SAM workspace](../workspace.html) for server inference. The [satellite atlas](../atlas.html) uses bundled geospatial data. [Ridgeline](../index.html) runs a separate synthetic ride simulation. Both work without a server endpoint.

The browser can remember an endpoint from a previous session. A fresh browser starts with no server configured. Check the address before submitting an area. A server you configure receives the selected bounds and grid settings.

The [tile exporter](../server/export_aoi_tiles.py) needs Pillow. The [segmentation script](../server/run_sam3_passability.py) uses PyTorch, OpenCV, NumPy, Pillow and the SAM 3 Python package. Supply a compatible local model checkpoint and tokenizer vocabulary. The model files are separate from this repository.

From the repository root on the inference host, copy the example configuration once, then edit `.env` to set `SAM3_PYTHON`, `SAM3_CHECKPOINT_PATH` and `SAM3_BPE_PATH` for that machine.

```sh
cp -n .env.example .env
python3 server/sam_roi_server.py --host 127.0.0.1 --port 8787
```

For a remote host, forward the port from your computer. Replace `develop` with your SSH host alias.

```sh
ssh -N -L 8787:127.0.0.1:8787 develop
```

Open [the local workspace](http://127.0.0.1:8140/workspace.html?lang=en). In its **SAM3.1** menu, enter `http://127.0.0.1:8787/sam/roi`. Save the address and check the connection. Select an area and use **Run SAM** to start analysis.

## Request and response

`GET /healthz` returns `{"status":"ok"}` when the API is reachable. This check does not load the model.

`POST /sam/roi` accepts the area, grid and imagery settings. This example requests a 2 km square with 10 m cells.

```json
{
  "center": { "lat": 37.6865, "lng": 127.408 },
  "bbox": { "south": 37.67752, "west": 127.39665, "north": 37.69548, "east": 127.41935 },
  "meters": { "width": 2000, "height": 2000 },
  "grid": { "n": 200, "cellM": 10 },
  "image": { "source": "Esri World Imagery", "zoom": 16, "size": 1536 }
}
```

The server responds with HTTP 202, a job ID and a `statusUrl`. Follow that URL until the job completes or fails. On completion, `resultUrl` points to `segmentation_grid.json`. The browser converts those cells into the mask layer.

[Return to the map guide](../README.md)
