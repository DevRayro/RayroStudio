-- An automatic match must resolve to one identical rigid accessory, never a name alone.
-- The downloaded model is intentionally kept detached. It is never executed or saved.
local function sameAsset(id)
    local contents=game:GetService("InsertService"):LoadAsset(tonumber(id))
    local found=false
    local count=0
    for _,obj in contents:GetDescendants() do
        if obj:IsA("Accessory") then
            count+=1
            local handle=obj:FindFirstChild("Handle")
            local model=handle and handle:FindFirstChildOfClass("SpecialMesh")
            local mesh,texture
            if model then
                mesh=model.MeshId
                texture=model.TextureId
            elseif handle and handle:IsA("MeshPart") then
                mesh=handle.MeshId
                texture=handle.TextureID
            end
            if mesh and texture and mesh:match("%d+")== (cfg.mesh or cfg.expectedMesh)
                and texture:match("%d+")==cfg.image then found=true end
        end
    end
    contents:Destroy()
    return found and count==1
end
local allowed,verified=pcall(sameAsset,cfg.marketId)
if not allowed or not verified then return {done=true,unconfirmed=true,unavailable=not allowed} end
